# Screen 06 — Audio Recording & Ink-Aligned Playback

*Presentation: Floating Lavender Glass `RecordingPill`, `Resume recording` banner & `PlaybackBar` overlays docked in the non-writing bottom corner (`zIndex.toolbar`)*  
*PRD IDs: `AUD-1`, `AUD-2`*  
*Mockups: [`../mockups/editor.html?state=audio-record`](../mockups/editor.html?state=audio-record), [`../mockups/editor.html?state=audio-play`](../mockups/editor.html?state=audio-play)*

*(Terminology note, D2f R8: the word **"sync"** is reserved strictly for Google Drive. Audio controls use **"Lining up with your audio"** / **"Audio replay"**, never "Syncing ink".)*

---

## 1. Entry, Palm-Safe Placement & Recovery

- **Trigger:** `mic` button (`44×44 pt`) in the Editor Right Utility Pill (`expanded`/`wide`/`regular`) or Overflow menu (`medium`/`compact`).
- **Palm-Safe Non-Writing Placement (`R12`):**
  - When Toolbar is docked **Top** (default), **Left**, or **Right**: Audio Pill / Playback Bar sits in the **non-writing bottom corner** above the page pill (`bottom: 76 pt`, or `88 pt` below `744 pt`, `left: 20 pt` for right-handed default; `right: 20 pt` for left-handed `P1`, lifting above any active B8 banner with an `8 pt` gap and always clearing `20 pt` side bands). Recordings are opened via the **More menu → Recordings** row (`audio.openPlayer`, `editor.more` Tools group) or the bottom-corner Recordings pill when the notebook has ≥ 1 live recording (never a standalone top-bar pill).
  - When Toolbar is docked **Bottom**: Audio Pill floats cleanly at **`top: 20 pt`**, centered between Left Document Pill and Right Utility Pill (or at `top: 84 pt` on narrow screens).
  - **Palm Guard:** Audio controls carry `.nen-palm-guarded` (`data-pen-active="true"` ignores touches while a pen contact is active and during post-pen touch lockout) and require a deliberate tap so resting palms never pause or stop a lecture recording.
- **Interrupted Recording Recovery (`AUD-1`, `R2f`, `R2h`):** Local 1-second chunk flushing runs silently (`recChunks` store, ADR-0003 §5); Screen Wake Lock stays active while recording.
  - **App backgrounded / interrupted (`R2f`):** Returning displays a calm non-modal **`Resume recording`** `SafetyBanner` (*"Recording paused when you left the app"* / *"Everything up to that point is saved."* + **`Resume recording`** / **`Dismiss`**), persisted on this device until acted on.
  - **Reloaded / crashed mid-recording (R1):** When boot recovery seals an interrupted recording into an existing notebook (trashed included), that notebook displays a one-time `SafetyBanner` (*"Recording stopped when NotEnoughNotes reloaded"* / *"Everything recorded before that is saved."* + **`Resume recording`** — or **`Play`** if the last saved chunk is more than 30 minutes old — and **`Dismiss`**), persisted on this device until acted on or the notebook is deleted.
  - **Orphaned chunks after crash in a deleted notebook (`R2h`):** On next launch, recovered audio appears in the Library as **`"Recovered recording – {date}"`** with the one-time `Recovered` label and **`Keep`** action.

---

## 2. Active Recording Pill (`RecordingPill`, `AUD-1`)

- **Dimensions:** `height: 52 pt` (`48 pt` at `compact`), `padding: 4 pt 4 pt 4 pt 14 pt`, `radius.full`, Lavender Glass (`shadow.glass`).
- **Anatomy (left → right):**
  1. **Status Indicator:** `9 pt` solid `status.recording` circle (gentle opacity pulse; static solid dot under Reduced Motion) + accessible label (`"Recording"` / `"Paused"` in `status.warning` when paused).
  2. **Elapsed Timer:** Tabular monospace `MM:SS` (`14:28`, `typography.scale.subhead`, `tabular-nums`). Does **not** announce every second to VoiceOver.
  3. **Live Level Waveform & Status:** 5 crisp vertical rounded bars (`height: 4–16 pt`) in `accent.brand` + calm `"Lining up with your audio"` caption (never `"Syncing ink"`).
  4. **Pause / Resume (`44×44 pt`):** `pause` (toggles to `play` with amber dot when paused).
  5. **Stop (`44×44 pt`):** `square` inside subtle `status.dangerBg` circle (`status.danger` icon) — finalizes the recording cleanly and reveals an action `ToastPill` (`≥ 8 s`, pauses on hover/focus, `R11`): *"Saved Lecture 14 · 14:28"* with 1-tap `Play` (permanent path: Recordings menu).
- **In Focus Mode:** Collapses beside the `44×44` Focus Exit Puck into a compact non-intrusive `recording dot + 14:28` indicator (`height: 44 pt`, tapping expands Pause/Stop).

---

## 3. Synced Audio Playback Bar (`AUD-2`)

Opened by tapping the floating **Recordings pill** (in the non-writing bottom corner above the page pill when a notebook has ≥ 1 live recording; hidden while recording, while the player is open, in Focus mode, or while a bottom panel like Zoom Box is open; icon-only below `640 pt`), via **More → Recordings**, or by tapping any timestamped ink stroke in Playback mode.

- **Dimensions:** Floating Lavender Glass capsule (`min-height: 56 pt`, `width: min(880px, calc(100vw - 40px))`, `padding: 6 pt 10 pt`, `radius.xl` at compact wrapping to 2 tidy rows with the scrubber + elapsed/total time on its own row, `radius.full` single-row at `regular+`), docked at `bottom: 24 pt` above the page pill.
- **Anatomy:**
  1. **Recording Selector** (when multiple recordings exist): subtle dropdown pill (`Lecture 14 · 42:10` + `chevron-down`, opening list with Rename and Delete options).
  2. **Transport Controls (`44×44 pt` each):**
     - **Skip Back 15 s** (`skip-back` with tiny `15` label)
     - **Play / Pause** (`play` / `pause`, `accent.solid` circular primary button)
     - **Skip Forward 15 s** (`skip-forward` with tiny `15` label)
  3. **Timeline Scrubber (`Slider`):** `44 pt` hit height, elapsed `12:44` and total `42:10` tabular timestamps, plus subtle lavender stroke-activity tick marks along the track showing where notes were written!
  4. **Playback Speed (`44×44 pt`):** Cycles `0.5× → 0.75× → 1× → 1.25× → 1.5× → 2×` (tabular text badge, e.g. `1.25×`).
  5. **Close Playback (`44×44 pt`):** `x` button restores normal full-opacity ink immediately.

### 3.1 In-Canvas Synced Ink Replay & Tap-to-Seek
- **Progressive Highlighting (`AUD-2`):** While playing back:
  - Strokes recorded **after** the current playhead render softly dimmed (`opacity: 0.25`, `REPLAY_FUTURE_OPACITY` in `src/features/audio/constants.ts`) so the page unfolds live as it was written.
  - The stroke written **at the active second** glows with a calm lavender under-halo (`var(--accent-wash)` at low opacity).
  - Strokes written **before** the playhead stay crisp at `opacity: 1`.
- **Tap-to-Seek (2 s Lead-In):** Finger-tapping any recorded stroke while playback is open seeks immediately to `max(0, tStart - 2000 ms)` so the user hears the context just before writing that word. A quiet caption above the playback bar reads *"Tap any handwritten stroke to jump to that moment"* on first play (dismissible).

---

## 4. Accessibility & Edge Cases
- **Microphone Permission & Start Errors:** Actionable microphone errors (`NotAllowedError`/`SecurityError` blocked, `NotReadableError`/`AbortError` in use, `NotFoundError`/`OverconstrainedError` missing, or unsupported browser) show a persistent `SafetyBanner` notice in `editor.banner` until dismissed or recording starts. Blocked access points to Safari settings (*"Microphone is blocked for this site. In Safari, tap aA → Website Settings → Microphone → Allow."*) with a **How to fix** sheet covering both Safari tabs and Home Screen apps. General start failures show an action toast (`≥ 8 s`, pauses on hover/focus) with **Try again**.
- **Never Blocks SW Updates Incorrectly:** While recording is active, Service Worker updates (`APP-1`) and contextual tips (`ONB-2`) are strictly suppressed until recording stops.
- **VoiceOver:** Region labeled `"Audio recording controls"` or `"Audio playback controls"`; explicit polite announcements on Start, Pause, Resume, Stop, and Speed change.
