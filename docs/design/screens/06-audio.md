# Screen 06 — Audio Recording & Ink-Synced Playback

*Presentation: Floating Lavender Glass `RecordingPill` & `PlaybackBar` overlays docked opposite the writing toolbar (`zIndex.toolbar`)*  
*PRD IDs: `AUD-1`, `AUD-2`*  
*Mockups: [`../mockups/editor.html?state=audio-record`](../mockups/editor.html?state=audio-record), [`../mockups/editor.html?state=audio-play`](../mockups/editor.html?state=audio-play)*

---

## 1. Entry & Non-Blocking Placement

- **Trigger:** `mic` button (`44×44 pt`) in the Editor Right Utility Pill (`expanded`/`wide`/`regular`) or Overflow menu (`medium`/`compact`).
- **Safe Non-Colliding Docking:**
  - When Toolbar is docked **Top** (default), **Left**, or **Right**: Audio Pill / Playback Bar floats centered at **`bottom: 24 pt`** (strictly clearing the 24 pt Home indicator, ≥ 20 pt horizontal margins, and ≥ 16 pt from the bottom-right `PageIndicatorPill`).
  - When Toolbar is docked **Bottom**: Audio Pill floats cleanly at **`top: 20 pt`**, centered between Left Document Pill and Right Utility Pill (or at `top: 84 pt` on narrow screens so it never touches the toolbar).
- **Zero-Data-Loss Visual Trust (`AUD-1`):** Local 1-second chunk flushing runs silently in the background (`recChunks` store, ADR-0003 §5); Screen Wake Lock stays active while recording. If iPadOS suspends the app mid-recording, returning shows a calm `ToastPill`: *"Recording saved at 14:28 before backgrounding."*

---

## 2. Active Recording Pill (`RecordingPill`, `AUD-1`)

- **Dimensions:** `height: 52 pt` (`48 pt` at `compact`), `padding: 4 pt 4 pt 4 pt 14 pt`, `radius.full`, Lavender Glass (`shadow.glass`).
- **Anatomy (left → right):**
  1. **Status Indicator:** `9 pt` solid `status.recording` circle (gentle opacity pulse; static solid dot under Reduced Motion) + accessible label (`"Recording"` / `"Paused"` in `status.warning` when paused).
  2. **Elapsed Timer:** Tabular monospace `MM:SS` (`14:28`, `typography.scale.subhead`, `tabular-nums`). Does **not** announce every second to VoiceOver.
  3. **Live Level Waveform:** 5 crisp vertical rounded bars (`height: 4–16 pt`) in `accent.brand` reacting to microphone amplitude (static calm icon under Reduced Motion).
  4. **Pause / Resume (`44×44 pt`):** `pause` (toggles to `play` with amber dot when paused).
  5. **Stop (`44×44 pt`):** `square` inside subtle `status.dangerBg` circle (`status.danger` icon) — finalizes the recording cleanly and reveals a 3-second `ToastPill`: *"Saved Lecture 14 · 14:28"* with 1-tap `Play`.
- **In Focus Mode:** Collapses beside the `44×44` Focus Exit Puck into a compact non-intrusive `recording dot + 14:28` indicator (`height: 44 pt`, tapping expands Pause/Stop).

---

## 3. Synced Audio Playback Bar (`AUD-2`)

Opened by tapping the Recordings pill (next to `mic` when a notebook has ≥ 1 recording) or tapping any timestamped ink stroke in Playback mode.

- **Dimensions:** Floating Lavender Glass capsule (`min-height: 56 pt`, `width: min(620px, calc(100vw - 40px))`, `padding: 6 pt 10 pt`, `radius.xl` at compact wrapping to 2 tidy rows, `radius.full` single-row at `regular+`), docked at `bottom: 24 pt`.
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
  - Strokes recorded **after** the current playhead render softly dimmed (`opacity: 0.28`) so the page unfolds live as it was written.
  - The stroke written **at the active second** glows with a calm lavender under-halo (`var(--accent-wash)` at low opacity).
  - Strokes written **before** the playhead stay crisp at `opacity: 1`.
- **Tap-to-Seek (2 s Lead-In):** Finger-tapping any recorded stroke while playback is open seeks immediately to `max(0, tStart - 2000 ms)` so the user hears the context just before writing that word. A quiet caption above the playback bar reads *"Tap any handwritten stroke to jump to that moment"* on first play (dismissible).

---

## 4. Accessibility & Edge Cases
- **Microphone Permission Denied:** Shows calm inline `ToastPill` / `Dialog`: *"Microphone access is turned off for Safari / NotEnoughNotes. Enable it in iPad Settings → Privacy & Security → Microphone."*
- **Never Blocks SW Updates Incorrectly:** While recording is active, Service Worker updates (`APP-1`) and contextual tips (`ONB-2`) are strictly suppressed until recording stops.
- **VoiceOver:** Region labeled `"Audio recording controls"` or `"Audio playback controls"`; explicit polite announcements on Start, Pause, Resume, Stop, and Speed change.
