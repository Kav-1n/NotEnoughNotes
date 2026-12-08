VERDICT: FIX NEEDED

**Counts:** 0 blocker · 6 major · 8 minor · 9 nit. One more item is already known; I judge it more severe than
recorded and list it separately, outside these counts.

# B8 audio UI quality check (Opus)

- **What:** an independent UI quality check of B8, audio recording and playback in time with the ink (PRD AUD-1,
  AUD-2). It was asked for under Kavin's 20:51 UTC rule: anything UI-related is authored and reviewed only by Opus or
  Neon.
- **Checker:** Antigravity, Claude Opus 5.5, on 2026-12-08. Task `task_de37f3c225bc`.
- **Code checked:** `ce226d3` (train 9 staging head) on branch `Kav-1n/b8-ui-check`. B8 was merged there as `e4d4b4d`;
  its review re-check passed at `ca47841`.
- **Report only:** no product or test code changed. A throwaway screenshot spec (`e2e/zz-b8-ui-check.spec.ts`) was
  deleted before this commit. Screenshots are in `.shots/b8-ui-check/`, which git ignores.
- **Read:** `06-audio.md`, `components.md` §5.2 and the Slider entry, the audio parts of `02-editor.md` and
  `11-settings.md`, the S13/S14 rows in `ia.md`, PRD §5.9 and §7, `docs/task-specs/B8.md`, the B8 review files and
  notes, and the B8 entries in `KNOWN_ISSUES.md` (lines 75 and 77).

## Summary for Kavin

When everything goes right, B8 is calm, tidy and on-brand. Recording, the pill, playback with your writing replayed
in time, and the resume banner all work well in portrait, landscape and Split View. The trouble is in the moments when
something goes wrong. Then the app either says the wrong thing or says nothing, and those are exactly the moments a
student in a lecture cannot afford to miss.

**What is good**
- The recording pill and the player sit in the bottom corner on the side away from the writing hand. They never cover
  the toolbar or the page pill. Every button is a full 44 pt, and a palm guard means a resting hand cannot stop a
  recording.
- Playback replays the page as it was written: strokes still to come are faded, the current stroke glows, and tapping
  a stroke with a finger jumps to 2 s before it. Tick marks on the scrubber show where you wrote.
- The screen-reader basics are in place. Every button has a name, the scrubber is a real slider that works with the
  arrow, Home and End keys, and start, pause, resume, stop and speed changes are announced politely. axe finds no
  problems on the pill, the player or the resume banner, in light or dark.
- Reduce Motion stops the pulsing dot. Reduce Transparency and Increase Contrast turn the glass solid.
- If you leave the app while recording, the audio is saved. When you come back, a clear banner offers **Resume
  recording**, and it fits even at 320 pt.
- Steady playback does not slow the editor: the probe measured no per-frame work and no layout reads while audio
  plays.

**Fix first**
1. **Tell the truth about microphone problems (M2, M1, M3).** Today a busy microphone, a missing one and a refused one
   all get the same message: "access is turned off". That message names a Settings page where Safari is not listed.
   It disappears after 3.5 s, and in Split View it is squeezed into a bubble that covers the page pill.
2. **Never fail silently (M5, M6).**
   - If starting fails after the microphone has opened, nothing appears on screen, but the microphone stays on.
   - If the page reloads during a lecture, the recording has stopped and nothing says so, so the student keeps writing
     without audio.
   - Fixing M6 means changing a spec rule ("no banner after recovery"), so it needs your ruling.
3. **Make the scrubber usable (M4).** It is about 100 pt wide even on a full-size iPad. In a 90-minute lecture each
   point of it is almost a minute of audio.

After that, the minors:
- show the tap hint only at first;
- stop saying "Lining up with your audio" when nothing is being linked;
- show the word "Paused" at every width;
- put focus back where it was after closing the menu or the player;
- use a lavender highlight in dark mode;
- batch the highlight redraws.

One cause of M3 is outside B8: the shared toast component wraps badly at narrow widths. It needs its own small fix.

## Findings

Severity scale: blocker (data loss or unusable) · major (a core flow misleads or breaks) · minor (rough edge, workaround
exists) · nit (polish).

### Major

#### M1. The "microphone is off" message sends people to the wrong Settings page
- **Where:**
  - The copy is in `src/ui/strings/editor.ts:109-110` (`audio.micPermissionDenied`).
  - It comes from the specs: `docs/design/ia.md:468` and `docs/design/screens/06-audio.md:62`.
  - It is shown from `src/features/audio/serviceRuntime.ts:307-311`.
- **What the user experiences:**
  - A student taps Record after once tapping "Don't Allow" (or with Safari's microphone setting on Deny). They read
    "Microphone access is turned off. Turn it on in iPad Settings → Privacy & Security → Microphone."
  - That list holds apps that asked for the microphone themselves; Safari and websites are not in it. A website's
    microphone access is controlled in Safari's own settings: Settings → Apps → Safari → Settings for Websites →
    Microphone (on older iPadOS, Settings → Safari), or for one site through Safari's page menu (**aA**) → Website
    Settings → Microphone.
  - The student looks in the wrong place, finds nothing, and cannot record the lecture.
- **Evidence:**
  - Shots: `webkit-{portrait,landscape,slim}-mic-denied-toast-light.png`.
  - The Safari paths come from a web search summary that cites apple.com support pages; the search tool returns only
    redirect links, so I could not open the pages themselves. The exact labels on iPadOS 26 are therefore
    **(unverified)**.
  - How a Home Screen web app's microphone permission is reset is also **(unverified)**.
- **Fix:**
  - Short copy that names the right place, for example: "Microphone is blocked for this site. In Safari, tap aA →
    Website Settings → Microphone → Allow."
  - A **How to fix** action that opens a small sheet with both paths (Safari's page menu, and Settings → Apps →
    Safari).
  - Update `ia.md:468` and `06-audio.md:62` to match.
  - Check the steps on a real iPad before shipping.
- **Test that fails today:** no automated test can prove a Settings path, so add it to the device checklist. A unit
  test next to A14 (`src/features/audio/service.test.ts:49`) that expects the denied toast to carry an action fails
  today, because it is a plain toast.

#### M2. Every failure to start is reported as "access is turned off"
- **Where:**
  - `serviceRuntime.ts:297-313`: a bare `catch {}` around `getUserMedia` always shows `audio.micPermissionDenied`.
  - `src/features/audio/recorder.ts:61-66` throws `NotFoundError` when `navigator.mediaDevices` is missing, and that
    lands in the same catch.
- **What the user experiences:** when the microphone is busy (another app holds it, for example a call in Slide Over),
  missing, or unusable, the student is told permission is off and sent to Settings (M1). There everything looks fine,
  and they have no idea what to do next.
- **Evidence:**
  - The probe made `getUserMedia` reject with `NotReadableError` (in use) and with `NotAllowedError` (denied).
  - The two screenshots are byte-identical in all three layouts. `md5sum` gives `e3d4e5c9…` (portrait), `b3a6aa2f…`
    (landscape) and `7c956b67…` (slim) for both `webkit-*-mic-in-use-toast-light.png` and
    `webkit-*-mic-denied-toast-light.png`.
  - Probe `micInUseToast` returns the denied copy.
- **Fix:** branch on `err.name`, add the three new strings, and keep the polite announcement (ToastPill already
  announces):

  | `err.name` | Message |
  |---|---|
  | `NotAllowedError`, `SecurityError` | the denied copy (M1) |
  | `NotReadableError`, `AbortError` | "The microphone is being used by another app. Close it and try again." (`audio.micInUse`) |
  | `NotFoundError`, `OverconstrainedError` | "No microphone found." (`audio.micMissing`) |
  | anything else | "Couldn't start recording. Try again." (`audio.startFailed`) |

- **Test that fails today:** a new case in `service.test.ts`, modelled on A14 (`:49-77`). Its capture adapter rejects
  with `new DOMException('', 'NotReadableError')` and it expects the key `audio.micInUse`; today it gets
  `audio.micPermissionDenied`. Add the same case for `NotFoundError`.

#### M3. Error toasts vanish after 3.5 s, and in Split View they become unreadable bubbles over the page pill
- **Where (B8):** `serviceRuntime.ts:307-311` shows the 17-word microphone instruction as a plain toast. A plain toast
  gets `DEFAULT_TOAST_MS = 3500` (`src/ui/overlays/ToastPill.tsx:29`) and no action; toasts with an action get at least
  8 s (`ToastPill.tsx:28`, `:64`).
- **Where (shared, outside B8):** `src/ui/overlays/Overlays.module.css:380-403`.
  - `inset-inline-start: 50%` with `translateX(-50%)` caps the shrink-to-fit width at half the viewport.
  - `border-radius: var(--radius-full)` turns a wrapped toast into an oval.
  - The icon span (`ToastPill.tsx:122-124`) is allowed to shrink.
- **What the user experiences:**
  - The student taps Record and a long instruction appears for 3.5 s. That is too short to read 17 words while also
    following the lecturer, and there is no way to bring the message back.
  - At 320 pt (Split View), the toast is a 160×142 pt oval of seven short lines, with its icon crushed to a dot,
    sitting on top of the "1 of 1" page pill.
  - The "Saved Recording 4 · 00:01 Play" toast is one of only two ways into playback (see the known item below). At
    slim width it is a three-line oval over "of 1".
- **Evidence:**
  - Slim: probe `toastBox` is 160×142 at (80, 634), and the page pill (`page-indicator-wrap`) is 89×44 at (20, 732),
    so they overlap.
  - Portrait (410×48) and landscape (440×48) are wide enough, but the icon renders at about 8 pt.
  - `webkit-portrait-mic-in-use-toast-dark.png` shows no toast at all: it expired during the light-theme axe check,
    about 3.5 s later.
  - Shots: `webkit-slim-mic-in-use-toast-{light,dark}.png`, `webkit-slim-mic-denied-toast-light.png`,
    `webkit-slim-selector-after-failed-start-light.png`.
- **Fix:**
  - **In B8:** show microphone and start errors in a `SafetyBanner`, which stays until dismissed and already lays out
    well at 320 pt (`webkit-slim-resume-banner-*.png`). The minimum is an action toast with **How to fix**, which
    lasts at least 8 s.
  - **In the shared ToastPill (outside B8; the coordinator routes it):**
    - centre the toast with `inset-inline: var(--size-edge-band); margin-inline: auto; inline-size: max-content;
      max-inline-size: min(440px, 100% - 2 × edge band)`;
    - give the icon `flex-shrink: 0`;
    - use `--radius-lg` once the text wraps;
    - keep the toast clear of the page pill's band.
- **Test that fails today:**
  - A `webkit-slim` `@layout` check in `e2e/b8-audio.spec.ts` that triggers the denied toast and expects it to be at
    least 280 pt wide and not to intersect `page-indicator-wrap`. Today it is 160 pt wide and overlaps.
  - A unit test that expects `audio.micPermissionDenied` to be shown with an action or `durationMs ≥ 8000`.

#### M4. The scrubber is about 100 pt wide on a full-size iPad
- **Where:**
  - `src/features/audio/ui/Audio.module.css:316`: `.playerStack` sets `inline-size: min(620px, …)`, as
    `06-audio.md:41` specifies.
  - `:430-436`: `.scrubberWrap` is `flex: 1 1 140px; min-inline-size: 96px`.
  - `:551-555`: the time label is hidden below 480 pt.
  - `:528-533`: the playhead is 14 pt.
  - The design system asks for more. `docs/design/components.md:138-139` (the Slider, explicitly used for audio
    scrubbing) wants a 24 pt thumb that grows to 28 pt with a floating value readout while dragging. `06-audio.md:48`
    wants elapsed and total times shown.
- **What the user experiences:**
  - In portrait (820 pt) and landscape (1180 pt), the scrubber is 99.6 pt wide. The bar stops at 620 pt, and the
    selector, three transport buttons, the time, the speed button and Close take the rest. In landscape about 540 pt
    of free width sits unused beside the bar.
  - In a 90-minute lecture, each point of scrubber is about 54 s, so finding a moment by dragging is guesswork. The
    14 pt playhead is a small target for a finger.
  - At 320 pt the scrubber gets its own row (122 pt), but the elapsed and total time are hidden. Dragging there gives
    no time feedback at all.
- **Evidence:**
  - Probe `scrubberBox.width`: 99.6 in portrait and landscape, 122 in slim, with `timeVisible: false` in slim.
  - Probe `playerBox`: 620 wide at x = 20 in an 1180-wide viewport.
  - Shots: `webkit-*-player-playing-{light,dark}.png`.
- **Fix:**
  - Let the bar use the room it has, for example `min(880px, 100vw − 2 × edge band)`.
  - Give the scrubber `flex: 1 1 auto` so it takes all the leftover width.
  - Keep elapsed and total visible at every width; on compact, put them on the scrubber's row.
  - Use the design-system thumb (24 pt, 28 pt while dragging, inside a 44 pt hit area) with the drag readout.
  - Update `06-audio.md:41`.
- **Test that fails today:** `@layout` assertions next to `e2e/b8-audio.spec.ts:353`. They expect the scrubber to be
  at least 40% of the bar and at least 300 pt wide on `webkit-landscape`, and `nen-audio-time` to be visible on
  `webkit-slim`. Today the scrubber is 16% of the bar and the time is hidden.

#### M5. If starting fails after the microphone opens, nothing is shown and the microphone stays on
- **Where:** `serviceRuntime.ts:321-373`.
  - After `getUserMedia` succeeds, these can still throw:
    - `docStore.open` (`:324`);
    - `recordings.create` (`:354`);
    - taking the locks (`:359-362`);
    - `startRecorderSession` (`:373`), which runs `new MediaRecorder(…)` and `recorder.start()`
      (`recorder.ts:405`).
  - The outer `try` has only a `finally` (`:485-487`), and the caller drops the promise
    (`void deps.audio.record(…)`, `src/features/audio/extensionRuntime.ts:145`).
  - `interruptedByNotebook.delete(notebookId)` (`:321`) runs before any of these steps, so a failed **Resume
    recording** also loses the resume banner.
- **What the user experiences:**
  - The student taps Record and nothing happens: no pill, no message.
  - iPadOS still shows its microphone indicator, because the stream is live, and the only way to turn it off is to
    close the tab.
  - When storage is full, `docStore.open` failing is a likely real-world trigger **(unverified)**, which is exactly
    when the student needs a clear message.
  - The Recordings list gains an empty "Recording 3 · 00:00".
- **Evidence:**
  - The probe replaced `MediaRecorder` with one whose constructor throws `NotSupportedError: Encoder unavailable`.
    Probe `m3` then showed:
    - state `idle` and `toastCount` 0;
    - `tracks: ["live"]`;
    - a new `Recording 3` with 0 segments;
    - the pill not visible;
    - an unhandled page error, which the suite's error guard (`e2e/support/test.ts:180`) turned into a test failure.
  - A retry worked (`m3Retry.state: "recording"`).
  - Shots: `webkit-*-mediarecorder-throws-light.png` (nothing on screen) and
    `webkit-*-selector-after-failed-start-light.png` (the empty "Recording 3 · 00:00").
  - The wake lock and the Web Lock taken at `:359-362` also stay held.
- **Related:**
  - `recorder.ts:401-403` treats a `MediaRecorder` `error` event only as "stopped" for the stop promise, and nothing
    tells the service. After an encoder error in the middle of a recording, the pill would keep ticking while nothing
    is captured **(unverified on a device)**.
  - This is the start-path version of review m4, which the fix round fixed for the stop path only.
- **Fix:**
  - Wrap everything after `getUserMedia` in `try/catch`. On failure:
    - stop the tracks;
    - release the locks and the doc;
    - trash the empty recording, or create the row only once the recorder has started;
    - restore the S13 prompt;
    - go back to idle;
    - show "Couldn't start recording. Try again."
  - Handle `recorder.onerror`: seal what was saved and tell the user, for example "Recording stopped. Audio up to
    12:04 is saved."
- **Test that fails today:** a `service.test.ts` case whose recorder factory throws on construction. It expects every
  track stopped, no new live recording, a toast, the state back at idle, and `record()` resolving rather than
  rejecting. Every expectation fails today.

#### M6. If the page reloads or crashes during a recording, nothing tells the student
- **Where:**
  - `serviceRuntime.ts:901-916`: `runBootRecovery` awaits `runAudioBootRecovery` and throws away its
    `RecoveredRecordingSummary[]`.
  - `src/features/audio/recovery.ts:84-92`: for a notebook that still exists, segments are appended silently
    ("never raises S13 banner").
  - The S13 prompt (`interruptedByNotebook`) lives only in memory, so a reload loses it.
  - The spec chose this: `docs/task-specs/B8.md:139` and `:213` say "no S13 banner after recovery". `ia.md:174` (S14)
    does describe a one-time Recovered badge or banner for interrupted audio chunks, but B8 gives one only when the
    notebook itself is gone.
- **What the user experiences:**
  - iPadOS Safari often reloads a tab that was in the background, and can kill a heavy tab even in the foreground.
  - A student who switches apps for a moment and comes back finds the note with no pill and no message. The "Recording
    saved at … before leaving the app" toast was shown while they were away.
  - Nothing says the recording stopped, so many students will keep writing with nothing recorded.
  - The audio up to the reload is kept (recovery works), but the student does not know that either.
- **Evidence:**
  - After a reload during recording, the probe found `bannerAfterReload: 0` and `toastAfterReload: null` in all three
    layouts.
  - Two tests lock this behaviour in: `e2e/b8-audio.spec.ts:215-219` expects zero `b8.resume` banners after the crash,
    and `service.test.ts:262` is titled "never raises S13 banner".
- **Fix (needs a coordinator ruling, because it changes the spec choice above):**
  - Save the interrupted-recording record (recording id, title, next segment, duration so far) next to the chunks.
  - After boot recovery, show the existing `SafetyBanner` in that notebook: "Recording stopped when the page
    reloaded" / "Everything up to 12:04 is saved", with **Resume recording** (a new segment of the same recording) and
    **Dismiss**.
  - Save the S13 prompt the same way so it survives a reload.
- **Test that fails today:** turn `e2e/b8-audio.spec.ts:219` around to expect a one-time notice in the notebook after
  the crash and reload, and `service.test.ts:262` to expect the recovered summary to reach the UI. Both fail today.

### Minor

#### m1. The tap hint never goes away
- **Where:** `src/features/audio/ui/AudioPlayerBar.tsx:154-159` renders `audio.tapInkHint` every time the player
  opens. The spec (`06-audio.md:57`) says "on first play (dismissible)". `src/features/audio/ui/audioUi.test.tsx:267`
  expects it to be there.
- **What the user experiences:**
  - The caption above the player shows every time and cannot be closed.
  - At 320 pt it wraps to two lines (280×41 pt). Hint and player together are 153 pt tall, about a fifth of the
    window.
  - It also sits under the open recordings menu and shows through it (n1).
- **Evidence:** probe `playerControls`: hint 311×26 (portrait and landscape) and 280×41 (slim). Shots:
  `webkit-*-player-playing-*.png` and `webkit-*-player-menu-light.png`.
- **Fix:**
  - Show the hint for the first two or three plays, with a counter saved in prefs.
  - Hide it after the first successful stroke tap, or when the user taps ×.
  - Hide it while the menu is open.
- **Test that fails today:** in `audioUi.test.tsx`, open the player a second time after a stroke-tap seek and expect
  no hint.

#### m2. "Lining up with your audio" shows when nothing is being linked
- **Where:**
  - `src/features/audio/ui/RecordingPill.tsx:105` shows the caption (`audio.linkingInk`, `editor.ts:98`) whenever the
    pill is not compact, both while recording and while paused.
  - Writing is linked only while recording, and only in the recording's own notebook: `clockSampleFor` returns `null`
    when paused (`serviceRuntime.ts:723`) or in another notebook (`:726-728`).
  - The editor pill shows in every editor (`src/features/audio/ui/AudioEditorOverlay.tsx:45-55`). That is by design,
    following the decision on review m5.
- **What the user experiences:**
  - While paused, the pill reads "Paused · Lining up with your audio", so the student may think their writing is
    still being linked.
  - In a second notebook it reads "Recording · Lining up with your audio", but nothing written there is linked, and
    nothing says which notebook the audio belongs to.
- **Evidence:**
  - Paused case: probe `pausedPillText` "00:14 / Paused / Lining up with your audio" (portrait; landscape is the
    same), and shots `webkit-{portrait,landscape}-rec-pill-paused-light.png`.
  - Second-notebook case: from reading the code above; no screenshot.
- **Fix:**
  - While paused, hide the caption or say "Writing isn't linked while paused".
  - In another notebook, show "Recording in {notebook}" as a button that goes back to that notebook.
  - Consider plainer wording overall, such as "Your writing is linked to this audio".
- **Test that fails today:** `audioUi.test.tsx:60` expects the caption on the recording pill. A paused-state test that
  expects the caption to be absent fails today.

#### m3. "Paused" is never written at slim width or in Focus mode, and the collapsed Focus badge shows it by colour only
- **Where:**
  - `Audio.module.css:199-203` hides the caption ("Recording" / "Paused") below 640 pt.
  - The compact global pill never shows it (`RecordingPill.tsx:96-107`, `src/features/audio/ui/GlobalRecordingPill.tsx:23`).
  - The collapsed Focus badge shows only the dot and the timer
    (`src/features/audio/ui/FocusRecordingBadge.tsx:61-80`).
  - The badge's accessible name is "{time}, Audio recording controls" in both states (`:65`).
- **What the user experiences:**
  - In Split View, in the Library and in Focus mode, a paused recording looks almost like a running one. The dot
    turns amber and stops pulsing (`Audio.module.css:3-11`, `:127-139`). The slim pill also swaps its button to ▶,
    which many people read as "playing".
  - With Reduce Motion on there is no pulse in either state, so in the collapsed Focus badge colour is the only cue
    (WCAG 1.4.1).
  - VoiceOver names the Focus badge the same way in both states (WCAG 4.1.2).
- **Evidence:**
  - Probe (slim): `pausedPillText: "00:11"`, with no word.
  - Probe (landscape): `focusToggleLabelRecording` and `focusToggleLabelPaused` are both "00:12, Audio recording
    controls".
  - Shots: `webkit-slim-rec-pill-paused-light.png`, `webkit-*-focus-badge-paused-light.png`.
- **Fix:**
  - Keep a short "Paused" word, or a pause glyph beside the timer, at every width and in the badge.
  - Put the state in the badge's name, for example "Recording paused, 00:12, audio controls".
- **Test that fails today:** in `audioUi.test.tsx`, put the Focus badge in the paused state and expect the toggle's
  accessible name to contain "paused".

#### m4. The scrubber's spoken value and drag handling need polish
- **Where:** `AudioPlayerBar.tsx:307-309` (the ARIA values), `:109-116` and `:323-326` (dragging).
- **What the user experiences:**
  - `aria-valuetext` is "00:07 / 00:13", which VoiceOver will probably read as digits and symbols rather than "7
    seconds of 13 seconds". `aria-valuenow` also rounds (8) while the text rounds down (00:07).
  - Each pointer move seeks the media and reads layout (`getBoundingClientRect` at `:112`). On iPad Safari, rapid
    seeks can make the audio stutter **(unverified)**.
  - Nothing shows the time while dragging (see M4).
- **Evidence:**
  - Probe `scrubberAria`: `valuetext` "00:07 / 00:13", `now` "8".
  - Probe `dragCurrentTimeWrites`: 21 `currentTime` writes for 20 moves.
- **Fix:**
  - Use spoken-style text such as "7 seconds of 13 seconds" or "1 hour 2 minutes of 1 hour 30 minutes".
  - While dragging, move the playhead and readout on every move, but seek at most once per frame or on release.
  - Cache the scrubber's position on pointer-down.
- **Test that fails today:** next to the single-tap test (`audioUi.test.tsx:292`), add a drag test that allows at most
  one seek per frame, and an `aria-valuetext` test that expects words.

#### m5. Focus gets lost, and the recordings menu is not exposed as a menu
- **Where:**
  - `AudioPlayerBar.tsx:77-80`: Escape closes the menu without returning focus.
  - `:398-407`: Close hides the bar, and focus drops to `<body>`.
  - The menu items have no role and no selected state, and the selector button has no `aria-haspopup`.
- **What the user experiences:**
  - A Magic Keyboard or VoiceOver user who presses Escape in the menu, or closes the player, lands at the top of the
    page and has to find their place again (WCAG 2.4.3).
  - VoiceOver does not say that the selector opens a menu, or which recording is playing (WCAG 4.1.2).
- **Evidence:** in all three layouts the probe found `menuFocusAfterEscape: "BODY"`, `focusAfterClose: "BODY"`,
  `selectorAria.haspopup: null`, and `menuItemAria` with role, current and checked all `null`.
- **Fix:**
  - Reuse the shared `src/ui/overlays/ContextMenu.tsx`, which already provides `role="menu"` and `menuitem` with
    keyboard handling.
  - Mark the playing recording (`menuitemradio` with `aria-checked`, or `aria-current`).
  - After Escape, return focus to the selector; after Close, return it to the control that opened the player.
- **Test that fails today:** a unit test that presses Escape in the open menu and expects `document.activeElement` to
  be the selector.

#### m6. In dark mode the playback highlight is a muddy grey on white paper
- **Where:**
  - `src/features/audio/replay.ts:452` reads the app-theme token `--accent-wash`. In `src/design/tokens.css` that is
    lavender-300 in light (`:74`) and lavender-900 in dark (`:371`, `:447`).
  - Pages stay white in dark mode, so the halo is dark purple-grey on white.
  - `replay.ts` already works out the page's tone for ink colours (`resolvePageTone`, `:130`, used at `:469`) but does
    not use it for the halo.
- **What the user experiences:** in dark mode, the "now playing" halo looks like a grey smudge rather than a lavender
  highlight, and it is harder to follow.
- **Evidence:** compare `webkit-*-player-playing-dark.png` with `webkit-*-player-playing-light.png`.
- **Fix:** choose the halo and flash colours by the page's tone, for example with a pair of tokens for light paper and
  dark paper.
- **Test that fails today:** in `src/features/audio/replay.test.ts`, with the app theme dark and a white page, expect
  the light-paper halo colour.

#### m7. The highlight overlay redraws on every camera change, a risk on dense pages
- **Where:**
  - `replay.ts:674-677` calls `drawOverlay` synchronously for every camera change.
  - `drawOverlay` (`:423-552`) reads layout (`getBoundingClientRect` at `:416` and `:436`) and computed styles
    (`readCssToken`, `:171-177`, called at `:452-453`).
  - It repaints all the recorded strokes on the page, which are taken out of the tiles while the player is open
    (`:342`).
- **What the user experiences:** while the player is open, every pan or zoom step repaints the recorded ink on the main
  thread. On a light page this is cheap. On a full lecture page, with hundreds of recorded strokes, it may make
  panning stutter just when the student is reviewing.
- **Evidence (rough):**
  - In headless WebKit on a loaded server (load average about 25), with only 3 strokes, 30 wheel steps caused 29–30
    synchronous redraws:

    | Layout | p95 | max |
    |---|---|---|
    | portrait | 5 ms | 10 ms |
    | landscape | 1 ms | 1 ms |
    | slim | 1 ms | 2 ms |

  - The builder's "< 2 ms p95 for 1,000 strokes" used a stub canvas, so the real cost at that size is unknown.
  - Steady playback is fine (see Smoothness).
- **Fix:**
  - Batch camera redraws to one per animation frame.
  - Cache the overlay's position and colours, and refresh them on resize or theme change.
  - Cache stroke bitmaps for each replay phase.
- **Test that fails today:** a `replay.test.ts` case that fires 10 camera changes in one frame and expects one redraw;
  today there are 10.

#### m8. Outside the editor, the global pill doesn't say what is recording or offer a way back
- **Where:** `GlobalRecordingPill.tsx:23` renders the compact pill (dot, timer, Pause/Resume, Stop).
  `src/app/audio/GlobalRecordingPillFill.tsx:20-21` shows it only when no notebook is open.
- **What the user experiences:** in the Library or Settings, the student sees a timer but not which notebook is
  recording. Tapping it does nothing, so to get back they have to find the notebook themselves. B8 meets its spec
  here; the spec is thin.
- **Evidence:** from reading the code; no screenshot was taken of the Library.
- **Fix:** add the notebook name (truncated), and make the timer area a button labelled "Back to {notebook}".
- **Test that fails today:** no test covers it. A unit test for `GlobalRecordingPill` that expects a "Back to …"
  button fails.

### Nit

- **n1. Menu over the hint.** The recordings menu (`Audio.module.css:607-621`, glass alpha 0.93 to 0.90 at
  `tokens.css:101`) opens over the tap hint.
  - In the test browser there is no blur, so the hint's text shows through under "Delete recording"
    (`webkit-*-player-menu-light.png`, `webkit-*-selector-after-failed-start-light.png`). On a device the blur
    probably softens it **(unverified)**.
  - Fix: hide the hint while the menu is open (m1), or give the menu an opaque surface.
- **n2. Copy with no next step, or easy to misread:**
  - "Storage is full — audio not saving" (`editor.ts:423`): add "Free up space on this iPad", ideally with a link to
    Settings → Storage.
  - "Could not save this recording." (`:431`) and "Nothing was recorded" (`:433`): add what to try, for example
    "Check the microphone and try again."
  - "Recording saved at 00:02 before leaving the app" (`:105`) reads like a clock time. Better: "Saved 2 seconds of
    audio before you left the app."
- **n3. Names and the list.**
  - Default names count trashed recordings (`serviceRuntime.ts:352`, `list({ includeTrashed: true }).length + 1`), and
    a failed start uses up a number (probe `selectorItemsAfterM3`: "Recording 3 · 00:00", then "Recording 4").
  - Menu items show only the name and length, so a notebook holding a term's lectures is hard to scan. Add the date.
- **n4. Short halo.** The glow lasts only as long as the stroke took to write (`replay.ts:37-49`). A dot or tick
  written in 100 ms glows for 100 ms, which is easy to miss at 1× and invisible at 2×. Keep it for at least about 1 s,
  or until the next stroke starts.
- **n5. Close label.** The Close button is named just "Close" (`AudioPlayerBar.tsx:401`). The VoiceOver rotor lists
  buttons without their region, so use "Close player".
- **n6. Empty rename.** Saving an empty name closes the dialog as if it worked and keeps the old name
  (`AudioPlayerBar.tsx:433-438`). Disable Save while the trimmed text is empty.
- **n7. Small render waste**, not measurable in the probe but cheap to memoise:
  - `buildSegmentTimeline` runs for every menu item on every render (`AudioPlayerBar.tsx:186`);
  - `parseToolbarPrefs` runs on every render of the overlay fill (`src/app/editor/audio/fills.tsx:45`);
  - `refreshSnapshot` calls `recordings.list()` and `strokeTicks()` on every audio emission, including each
    recording-timer tick (`extensionRuntime.ts:71-98`).
- **n8. Banner covers the page pill.** While shown, the resume banner covers the page pill (shared `SafetyBanner`
  placement; `webkit-landscape-resume-banner-*.png`). It is short-lived, but the page count disappears.
- **n9. Different skip steps.** Plain arrow keys step 10 s (`src/features/audio/constants.ts:20`), while the visible
  skip buttons and Shift+arrow step 15 s (`:19`, `:21`). Pick one step, or say so in the slider's help.

## Known items

### Judged more severe than recorded (not in the counts)
- **The Recordings pill was deferred to V1** (A9; `docs/notes/B8.md:109`, `docs/task-specs/B8.md:233`).
- Without it, there are only two ways into playback:
  - More → Recordings, which is enabled only when the note has recordings (`extensionRuntime.ts:179`);
  - the 8 s "Saved … Play" toast right after Stop, which is malformed at slim width (M3).
- A student who opens yesterday's lecture notes sees nothing in the main chrome to say the note has audio. That hides
  the main promise of AUD-2.
- Recommendation: bring a minimal entry forward before release, for example a quiet "has recordings" mark on the mic
  button, or a small Recordings pill in the right-hand utility pill.

### Known, not counted
- `KNOWN_ISSUES.md:75` (with finger drawing on, a finger tap draws and cannot seek) and `:77` (recording format
  portability).
- Review items m1 to m5 and the re-check follow-ups m-a, n-a and n-b (`docs/notes/B8-review.md`). M5 above is the
  start-path version of review m4.
- The 0.25 future-stroke opacity and the S13 banner copy taken from `ia.md` (`docs/notes/B8.md:107-108`).
- axe "region" (moderate) on toasts that sit outside a landmark (the shared ToastPill).

## Test coverage (area 8)

The audio flow tests (`e2e/b8-audio.spec.ts:34`, `:187`, `:229`) run on `webkit-portrait`, `webkit-landscape` and
`chromium-landscape`. The two `@layout` tests (`:353`, `:385`) also run on `webkit-slim`, `-split`, `-1024` and
`-pro13`, but they check only geometry and axe.

| Flow | Covered today | Gap: would a regression be caught? |
|---|---|---|
| Start, pause, resume, stop; pill, global pill, Focus badge | E2E `:34`; `audioUi.test.tsx:30` | Yes for the happy path. No check of "Paused" at slim width or in the badge (m3). |
| Microphone denied | Unit A14 (`service.test.ts:49`) | No E2E. Nothing checks the toast's copy, duration or layout (M1, M3). |
| Microphone in use, missing or unsupported; a throw during start | None | M2 and M5 would ship unnoticed. |
| Leaving the app (S13) | Unit `service.test.ts:188`; E2E `:34` | Covered. |
| Reload or crash (S14) | Unit `service.test.ts:262`; E2E `:187` | Both expect *no* notice, so they lock M6 in. |
| Playback, speed, rename, delete, missing audio | Unit `service.test.ts:349`; E2E `:229` | Covered. |
| Scrubber | Single tap (`audioUi.test.tsx:292`); keys (`:270-288`) | No drag test, no `aria-valuetext` test, no width check (M4, m4). |
| Tap a stroke to seek | E2E `:313-325` | It uses `invokeGestureTapAt`, which calls the `selection.selectAt` action through `__nen.services` (`e2e/support/audio.ts:413-436`), not a real pointer. A regression in hit-testing, the palm guard or finger-tap routing would not be caught. |
| Highlight timing | `replay.test.ts` | Phases are unit-tested. No check of the halo colour by page tone (m6). |
| Layout | `@layout` `:353`, `:385` | Pill and bar geometry only. No toast geometry, scrubber width, hint and menu overlap, or long recordings list. |
| Keyboard focus | None | No test of Escape or focus return, and no `aria-haspopup` check (m5). |
| Reduce Motion, Reduce Transparency | None | Both work today (probe `pulseAnimReduced: []`), but no test guards them. |
| Smoothness | Snapshot exposes `replayRedrawCount` and `lastReplayRedrawMs` | No budget test for redraws while panning (m7). |

## Smoothness (area 7)

The numbers are rough: headless WebKit on a server with a load average of about 25.
- **Steady playback, 2 s:** about 65 DOM mutations in the bar (time label, scrubber and ARIA values), 0 overlay
  redraws and 0 layout reads. Highlighting is event-driven, with no per-frame polling. This is fine.
- **Pan while the player is open, 30 wheel steps:** one synchronous overlay redraw per step (m7). It is cheap with 3
  strokes; with a dense page the cost is unknown.
- **Recording:** each timer tick re-renders the pill and recomputes the editor snapshot (n7). This is small, but it
  runs for the whole lecture.
- The probe also counted 808 to 4,124 `getBoundingClientRect` calls across the whole app during the 30-step pan. There
  is no baseline, so I do not attribute them to B8; they may be worth a look by whoever owns the engine.

## Outside B8 (for the coordinator)
- **Toast wrapping:** the shared ToastPill wraps into half-width ovals with a crushed icon
  (`Overlays.module.css:380-403`, `ToastPill.tsx:122-124`). This affects every long toast at slim width, not only
  B8's. It deserves its own small fix (see M3).
- **Dark-mode lines:** every dark screenshot shows faint vertical lines about every 256 pt across the page, and one
  horizontal line, even before playback (for example `webkit-landscape-rec-pill-dark.png`). They look like tile seams
  in the ink renderer. They are not in `KNOWN_ISSUES.md`, and they may be an artifact of headless WebKitGTK
  **(unverified on a device)**.
- **Dialog role:** `src/ui/overlays/Dialog.tsx:61` always uses `role="alertdialog"`, so B8's Rename dialog is
  announced as an alert. Only destructive confirmations should use it.

## D4 notes (direction 3 restyle; not counted as findings)
- **Focus ring:** B8's controls use a 2 px ring with no halo. `components.md:19` asks for 2.5 px plus a 5 px halo; D4
  should apply it to the pill, the player, the scrubber and the menu.
- **Glass:** menus and toasts are 0.90 to 0.93 alpha (light `tokens.css:101`, dark `:394`), and stacked layers show
  through (n1). Consider an opaque surface for menus.
- **Paused colour:** paused uses amber `--status-warning`. If D4 changes it, keep a cue that is not colour (m3).
- **Timer figures:** when moving to Inter, keep tabular figures for the timers and the scrubber's times.
- **Scrubber:** restyle it to the Slider spec (24 pt thumb, 28 pt while dragging with a readout, 44 pt hit area), as
  in M4.
- **Halo token:** define a halo token by page tone instead of reusing `--accent-wash` (m6).
- **Pulse in dark:** check the pulsing dot's contrast in dark mode at the low point of the pulse (opacity 0.38). On
  dark glass it is a dim maroon in `webkit-landscape-rec-pill-dark.png`.

## Commands and results
- `. scripts/env.sh && nice -n 10 npx vitest run --maxWorkers=2 src/features/audio src/app/audio`: **6 files,
  23 tests passed** (12.99 s).
- `npm run build:e2e`: exit 0. This replaced the old `dist-e2e` from B8's branch.
- The throwaway spec was run once per project, each time with
  `E2E_PORT=5890 nice -n 10 npx playwright test e2e/zz-b8-ui-check.spec.ts --project=<p> --workers=2`:
  - `webkit-portrait`: 1 m 31 s.
  - `webkit-landscape`: 1 m 10 s.
  - `webkit-slim`: 1 m 9 s. The test is tagged `@layout` because the slim project only runs `@layout` tests.
  - Each run reports "1 failed". That is only the suite's error guard (`e2e/support/test.ts:180`) catching the
    deliberate `NotSupportedError` from the M5 probe; every probe and screenshot completed.
- `chromium-landscape` was not run, to keep server load down. No typecheck or lint was needed, because no code
  changed.

## Screenshots

There are 42 PNGs (14 states × 3 layouts) plus 3 probe files, all in
`/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b8-audio/.shots/b8-ui-check/`. File names are
`webkit-{portrait,landscape,slim}-<state>.png`; the layouts are 820×1180, 1180×820 and 320×800. I looked at every one.

| State (`<state>`) | Portrait | Landscape | Slim |
|---|---|---|---|
| `rec-pill-light` | Pill 366×52 bottom-left, above the page pill; clean | Same; mic button shows its active ring | Compact pill 173×48: dot and "00:06" only, no word |
| `rec-pill-dark` | Clean dark glass; faint tile lines on the page (Outside B8) | Same; recording dot is dim maroon at its low point (D4) | Compact; readable |
| `rec-pill-paused-light` | "Paused · Lining up with your audio" (m2) | Same (m2) | Only the amber dot and a ▶ button; no word (m3) |
| `focus-badge-paused-light` | 44 pt badge beside the puck; paused shown only by the amber dot (m3) | Same | Same |
| `player-playing-light` | Bar 620 wide; scrubber about 100 pt (M4); past, current and future strokes clear | Bar 620 of 1180; about 540 pt unused (M4) | Two rows, 280×153 with the hint; no time shown (M4) |
| `player-playing-dark` | Halo grey on white paper (m6); tile lines | Same (m6) | Same (m6) |
| `player-menu-light` | Menu opens above the bar; hint text shows through (n1) | Same (n1) | Menu fits at 280 pt; hint shows through |
| `resume-banner-light` | Clear copy, Resume and Dismiss buttons at 44 pt; covers the page pill (n8) | Same (n8) | Buttons stack neatly at 320 pt |
| `resume-banner-dark` | Readable; axe clean | Readable; axe clean | Readable |
| `mic-in-use-toast-light` | Shows the *denied* copy (M2); 410×48, icon about 8 pt | Same, 440×48 (M2) | 160×142 oval over the page pill, icon a dot (M3) |
| `mic-in-use-toast-dark` | **No toast**: it expired after 3.5 s (M3) | Toast visible; same copy | Oval over the page pill (M3) |
| `mic-denied-toast-light` | Byte-identical to `mic-in-use-toast-light` (M2) | Identical (M2) | Identical (M2) |
| `mediarecorder-throws-light` | Nothing on screen after a failed start (M5) | Same (M5) | Same (M5) |
| `selector-after-failed-start-light` | Empty "Recording 3 · 00:00" in the menu (M5, n3) | Same | Same; the "Saved … Play" toast is a three-line oval over "of 1" (M3) |

Probe files: `webkit-portrait-probe.json`, `webkit-landscape-probe.json` and `webkit-slim-probe.json`. They hold the
element sizes, ARIA values, axe results, smoothness counters and the M5 and M6 probe states quoted above.
