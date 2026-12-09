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

## Re-check 1 (2026-12-08, claude-opus-5-5)

VERDICT: FIX NEEDED

**Counts (new findings in this re-check):** 0 blocker · 2 major · 2 minor · 8 nit. Of the 23 in-scope items, 22 are
fixed and n3 is partly fixed. R1 to R4 and both shared-UI exceptions are met. R5 is met except for one clause: the
pill "never overlaps the page pill, toasts or banners". It stays clear of the page pill, but toasts cover it (RM1) and
it covers every B8 banner (RM2).

- **What:** re-check 1 of B8 UI fix round 1 by gemini-4-neon. I checked it against my findings above and the
  coordinator rulings R1 to R5 (the last entry of "Coordinator rulings" in the B8 spec on main, `50e9a3c`; Kavin
  confirmed R1 and R5 at 22:00 UTC).
- **Checker:** Antigravity, Claude Opus 5.5 (a different model family from the author), task `task_27098d60ffc0`.
- **Code checked:** `a6b61a9` on `Kav-1n/b8-uifix`, branched from `Kav1n/train-9-stage` at `3c97491`. That is eight
  fix commits (`031c967` to `0eea8aa`) plus the hand-off note `docs/notes/B8-uifix.md`, 32 files in all.
- **Report only:** no product or test code changed.
  - The throwaway probe specs `e2e/zz-b8-recheck1.spec.ts` and `e2e/zz-b8-recheck1-import.spec.ts` were deleted
    before this commit.
  - Every temporary revert and mutation was restored. `git status` showed nothing but this note.
  - Screenshots and probe files are in `.shots/b8-recheck1/`, which git ignores.

### Summary for Kavin

The fix round did what the first check asked. The moments when something goes wrong are now honest.
- **Microphone problems:** blocked, busy and missing microphones each get their own message. Each message stays on
  screen as a banner until you act. For blocked access there is a How to fix sheet with the Safari steps. The exact
  iPadOS menu names stay marked unverified until someone tries them on an iPad.
- **Failed start:** if starting fails after the microphone has opened, the microphone is released, no empty recording
  is left behind, and a toast with **Try again** says what happened.
- **Reload:** if the page reloads during a lecture, a warning banner says "Recording stopped when NotEnoughNotes
  reloaded" and offers **Resume recording**, which continues the same recording. Until you act, it comes back after
  every reload.
- **Player:** the scrubber is about 360 pt wide on a full-size iPad (it was about 100 pt). The tap hint goes away after
  three plays, "Paused" is written at every width, and the dark-mode highlight is lavender.
- **Recordings pill:** a note now shows that it has audio. The pill sits above the page pill, hides at the right
  times and opens the latest recording.

Two things at the bottom of the screen are still wrong:
1. **Toasts now cover the audio controls (RM1).** To stop toasts covering the page pill (M3), every toast moved up
   52 pt, into the band where the recording pill and the player sit.
   - In portrait, Split View and slim, the "Storage is full — audio not saving" warning stays up until storage
     recovers. While it is up, it covers Pause and Stop of the running recording.
   - The 8 s "Saved … Play" toast covers the scrubber of the player that its own Play button opens.
2. **The Recordings pill sits on top of the audio banners (RM2).** R5 says it never overlaps banners, but it overlaps
   all four B8 banners at every width. At 320 pt it covers the start of the "Resume recording" button.

Both are layout fixes. After them come two minors and eight nits:
- the audio corner follows the toolbar's dock setting even where the toolbar cannot dock at the bottom;
- after you tap a banner button, keyboard focus is lost.

### Item-by-item

"Failure confirmed" means I took the fix out of the working tree, or changed one line, and ran the named test. It
failed for the right reason, and I then restored the file. Unless a row says otherwise, unit tests are in
`src/features/audio/`, `audioUi.test.tsx` is in `src/features/audio/ui/`, and E2E line numbers are in
`e2e/b8-audio.spec.ts`.

| Item | Fixed? | Test | Failure confirmed? | Runtime evidence |
|---|---|---|---|---|
| M1 Safari copy, How to fix | Yes | `service.test.ts:56`; `audioUi.test.tsx:409`; E2E `:452` | Yes. `serviceRuntime.ts` taken out: `:56` fails (`startErrorFor` missing). `ResumeRecordingBanner.tsx` taken out: `:409` fails ("Unable to find … Microphone access is blocked") | The sheet is `role=dialog`, `aria-modal` and labelled. Focus starts on a 44×44 Close. Size 280×360 at 320, 467×390 at 507, 600×341 at ≥ 820. On close, focus returns to a button. Paths marked **(unverified)** (`B8-uifix.md:49`, `:120`, `:123`) |
| M2 errors told apart | Yes | `service.test.ts:91`; `audioUi.test.tsx:409` | Yes. `serviceRuntime.ts` taken out: `:91` fails | Separate "Microphone is in use" and "Microphone access is blocked" banners. No toast next to them (`micInUseToastCount` 0) |
| M3 errors ≥ 8 s, banners, slim wrapping | Yes, but it caused RM1 | `service.test.ts:56`, `:91`; `overlays.test.tsx:346`; E2E `:452` | Partly. `serviceRuntime.ts` taken out: `:56` and `:91` fail. With the ToastPill and CSS changes taken out, every unit test still passes; only E2E `:452` guards the layout | At 320 the import-error toast is 280×90: 4 lines, a 16 pt icon, radius 16. No error toast goes in under 8 s |
| M4 scrubber width | Yes | E2E `:365` (≥ 300 pt and ≥ 0.35 of the bar at ≥ 1024) | Not run (CSS, guarded only by E2E) | 357.6 of 880 pt (0.41) at 1024, 1180 and 1366; 257.6 at 820; 366.6 at 507; 179.6 at 320. Elapsed and total time show at every width |
| M5 failure after `getUserMedia` (R4) | Yes | `service.test.ts:163`; E2E `:452` | Yes. `serviceRuntime.ts` taken out: `:163` fails ("promise rejected NotSupportedError instead of resolving"). Track-stop loop removed: `:163` fails | State idle, tracks `ended`, no new row. Toast "Couldn't start recording. Try again." with **Try again**. Retrying makes "Recording 4". No page errors |
| M6 reload notice (R1) | Yes | `service.test.ts:448`, `:532`, `:550`; `audioUi.test.tsx:111`, `:409`; E2E `:189` | Yes. `serviceRuntime.ts` taken out: `:448` fails. `runBootRecovery` forced to always continue: `:448` fails. `persistInterruptedPrompts` made a no-op: `:448` fails | Exact copy, warning tone, mic-off icon. Resume keeps the `recordingId` (segments 1 → 2 → 3). The notice shows again after a second reload, never appears together with S13, and Resume clears it |
| m1 tap hint | Yes | `audioUi.test.tsx:409` | Yes. `AudioPlayerBar.tsx` taken out: `:409` fails (the hint's Dismiss is not found) | Shows on the first 3 opens only (`constants.ts:28`). 44×44 Dismiss. A stroke-tap seek also dismisses it (`replay.ts:748`). Hidden under the menu |
| m2 caption while paused | Yes | `audioUi.test.tsx:409` | Yes. `RecordingPill` and `FocusRecordingBadge` taken out: 2 tests fail ("expected `<span captionHint>` to be null") | No caption while paused |
| m3 "Paused" written | Yes | `audioUi.test.tsx:409` | Yes, the same revert (2 tests fail) | "Paused" label 42.5×15.6 at every width. Focus badge reads "Paused 00:21". The toggle is named "Recording paused, 00:21, Audio recording controls" |
| m4 slider value and drag | Yes | `audioUi.test.tsx:163` | Yes. `AudioPlayerBar.tsx` taken out: `:163` fails | `aria-valuetext` reads "9 seconds of 22 seconds" and `aria-describedby` is set. A drag writes the time 2 to 4 times (was 21) |
| m5 menu semantics, focus | Yes, with two gaps (Rn2, Rn3) | `audioUi.test.tsx:409`; E2E `:421-428` (Escape returns focus) | Yes. `AudioPlayerBar.tsx` taken out: `:409` fails | `role=menu` and `menuitem`, arrow keys, Escape. Closing from More returns focus to "More options" |
| m6 dark-mode halo | Yes | `src/features/audio/replay.test.ts:629` | Yes. `replay.ts` taken out: `:629` fails | Lavender halo (`webkit-landscape-player-playing-dark.png`) |
| m7 batched redraws | Yes | `replay.test.ts:629` | Yes, the same revert | 1 overlay redraw per frame while panning |
| m8 global pill names the notebook | Yes | `src/app/audio/GlobalRecordingPillFill.test.tsx` | Yes. Taken out: fails ("Unable to find button 'Back to Cross-Route Audio'") | "Back to {notebook}" |
| n1 menu over the hint | Yes | E2E only | Not run (CSS) | Opaque menu, rgb(242, 239, 250). The hint is hidden while the menu is open |
| n2 copy | Yes | E2E `:593` checks only the prefix "Nothing was recorded" | Not run (copy) | `src/ui/strings/editor.ts:105`, `:423`, `:431` and `:433` read as proposed |
| n3 names and list | Partly | `service.test.ts:163` (a failed start uses no number) | Yes for names (`:163`). No test for the date | A failed start uses no number, and trashed recordings no longer count. The date never shows (Rn1), and default names can now repeat (Rn8) |
| n4 halo ≥ 1 s | Yes | `replay.test.ts:629` | Yes. `replay.ts` taken out | |
| n5 "Close player" | Yes | `audioUi.test.tsx:361-362` | Yes. `AudioPlayerBar.tsx` taken out: `:163` fails | The button is named "Close player" |
| n6 empty rename | Yes | `audioUi.test.tsx:375`; `src/ui/overlays/overlays.test.tsx:318` | Yes. `Dialog.tsx` taken out: `:318` fails | Save is disabled while the trimmed name is empty |
| n7 wasted renders | Yes | None (performance) | n/a | Memoised at `AudioPlayerBar.tsx:124-140`, `src/app/editor/audio/fills.tsx:46-52` and `extensionRuntime.ts:82` |
| n9 one skip step | Yes | `audioUi.test.tsx:163` | Yes. Step changed from 5 s to 10 s: `:163` fails | Arrow keys 5 s; Shift+arrow, Page Up and Page Down 15 s; Home and End jump to the ends. Same at every width, and the slider's description says so |
| R1 | Met | As M6 | As M6 | Kept on this device only (`LocalStore` meta, never synced). **Play** replaces Resume after 30 min (`:532`, `:550`). The S13 notice is persisted too (`s13AfterReload` 1). Dropped at boot when the notebook is purged or gone (`serviceRuntime.ts:1143-1147`) |
| R2 | Met | As M1 and M2 | As M1 and M2 | Errors mapped by `err.name`. How to fix sheet. Safari paths marked **(unverified)** |
| R3 | Met | As M3 | As M3 | No error message goes in under 8 s, and microphone errors are banners. Queue delay: see Rn5 |
| R4 | Met | As M5 | As M5 | The microphone and the Web Lock are released. No row is created and no number is used. `onerror` seals the recording |
| R5 | Partly | `audioUi.test.tsx:409`; E2E `:365` on slim, split, 1024 and pro13 | Yes. `AudioEditorOverlay.tsx` taken out: `:409` fails | Bottom-start, above the page pill. Hidden while recording, with the player open, in Focus mode and with the Zoom Box open (count 0, then back to 1). Named "Recordings, 1". 48×44 and icon-only at 320 and 507; 133.5×44 with its label at ≥ 820. Opens the most recent recording, never covers the page pill, and axe is clean. `06-audio.md:40` (the ruling's `:39`) is updated. **Fails "never overlaps toasts or banners"** (RM1, RM2) |
| Exception 1 ToastPill | Met (scope) | E2E `:452` (toast geometry at 320) | Not run (CSS) | `ToastPill.tsx` only adds class names, and `Overlays.module.css:379-408` changes only layout. Its new bottom offset causes RM1 |
| Exception 2 Dialog props | Met | `overlays.test.tsx:318` | Yes. `Dialog.tsx` taken out: `:318` fails | Both props are marked `// B8 (fix)`, the defaults are unchanged, and only Rename uses them (`AudioPlayerBar.tsx:648-651`) |

### New findings

Same severity scale as above. Overlaps are in px² of CSS pixels. "Blocked" means `elementFromPoint` at the control's
centre returns the covering element. Widths: 320 = `webkit-slim`, 507 = `-split`, 820 = `-portrait`,
1024 = `-1024`, 1180 = `-landscape`, 1366 = `-pro13`.

#### RM1 (major). Toasts now sit in B8's bottom band and cover the recording pill and the player

- **Cause:** Exception 1 moved `.toast` up into B8's band.
  - Before (`3c97491`), the toast sat at `max(safe area, 24)`. A one-line toast ended at 68 pt, below B8's band.
  - Now it sits at `max(safe area, 24) + 44 + 8` = 76 pt, centred, up to 440 pt wide
    (`src/ui/overlays/Overlays.module.css:379-408`).
  - B8's `.editorAnchor` also sits at 76 pt, or 88 pt below 744 pt (`src/features/audio/ui/Audio.module.css:13-26`).
  - Toasts come from one FIFO queue (`src/app/status/toasts.ts:60-109`) and are drawn above everything
    (`--z-toast`).
- **Evidence:**

| Toast | Covers | 320 | 507 | 820 | 1024 | 1180 | 1366 |
|---|---|---|---|---|---|---|---|
| "Storage is full — audio not saving. Free up space on this iPad." (stays up: `durationMs` 0) | recording pill | 11,698; pill, Pause and Stop blocked | 10,635; pill, Pause and Stop blocked | 6,045; Pause and Stop blocked | 761; covers the right 10 pt of Stop | none | none |
| "Saved Recording N · mm:ss" with Play (8 s) | player | 12,880; scrubber blocked | 13,832; scrubber blocked | 17,429; Play/Pause and scrubber blocked | 17,441; scrubber blocked | not captured (the toast had expired under load) | 17,267; right half of the scrubber |
| "Saved N seconds of audio before you left the app." | S13 banner | 14,504; "Resume recording" blocked | 16,975; title and body covered | 2,628 | 2,666 | 2,084 | 1,469 |
| Saved toast, or the toast with the S13 banner | Recordings pill | 1,926 to 2,130; blocked | 250 to 506 | none | none | none | none |

- **Screenshots:**
  - Mine: `webkit-split-quota-toast-light.png`, `webkit-1024-quota-toast-light.png` (Stop half hidden),
    `webkit-portrait-toast-with-player-light.png` and `webkit-split-s13-with-toast-light.png`.
  - From the B8 spec's own run: `webkit-split-not-saving-warning-light.png`. The pill, its "Not saving" caption,
    Pause and Stop all sit under the toast, and the test passes.
  - The fixer's: `.shots/b8-uifix/webkit-portrait-not-saving-warning-light.png` and
    `webkit-slim-recordings-pill-light.png`.
- **Docked toolbar:** when the toolbar is docked at the bottom (the three-island layout, ≥ 820 pt), toasts now sit
  directly on top of it, with 0 pt gap.
- **Why major:** the quota warning never times out, and it appears exactly when the recording is at risk. In
  portrait, the usual orientation for notes, and in Split View and slim, it hides Pause and Stop while recording. The
  Saved toast's own Play button opens a player that the toast then covers.
- **Why no test caught it:** `expectGeometryPass` (`e2e/support/geometry.ts`) never looks at toasts. The `@layout`
  tests never measure a toast against B8's controls; `b8-audio.spec.ts:615-624` shows the quota toast and the
  not-saving pill together and passes.
- **Fix:**
  - Give toasts a bottom offset that clears the editor's bottom chrome. For example, the audio overlay publishes its
    height as a CSS variable on the editor root and `.toast` adds it; or toasts move above the band while it shows.
  - Consider turning the quota warning into a `SafetyBanner` (it needs action, R3) or a state of the pill, which
    already says "Not saving".
  - Add `@layout` checks of toast against pill, Pause, Stop, scrubber, Play/Pause and banners at 320, 507, 820 and
    1180.

#### RM2 (major). The Recordings pill covers every B8 banner (R5)

- **Cause:**
  - Banners render in `.banners`, 20 pt from the bottom at `--z-toolbar`
    (`src/app/editor/EditorScreen.module.css:31-36`).
  - The Recordings pill is also at `--z-toolbar` and comes later in the DOM. It shows whenever the state is idle and
    the notebook has a live recording (`src/app/editor/audio/fills.tsx:58-63`,
    `src/features/audio/ui/AudioEditorOverlay.tsx:93`). Neither condition checks for a banner, and every B8 banner
    appears while the state is idle.
- **Evidence (pill × banner overlap):**

| Banner | 320 | 507 | 820 | 1024 | 1180 | 1366 |
|---|---|---|---|---|---|---|
| S13 "Recording paused when you left the app" | 2,130 | 2,130 | 935 | 935 | 935 | 935 |
| R1 "Recording stopped when NotEnoughNotes reloaded" | 2,130 | 2,130 | 935 | not measured (editor still opening) | in the shot (pill over the banner's top edge) | 935 |
| "Microphone is in use" | 2,130 | 1,186 | 2,537 | 2,537 | 2,537 | 2,537 |
| "Microphone access is blocked" | 2,130 | 2,101 | 2,537 | 2,537 | 2,537 | 2,537 |

- **What it looks like:** the pill sits over the banner's icon and the start of its title.
  - At 320 it covers the "R" of the **Resume recording** button, so a tap on the start of that button opens the player
    instead (`webkit-slim-resume-banner-light.png`).
  - Also visible in `webkit-split-s13-with-toast-light.png` (the "2" badge over the banner icon) and
    `webkit-landscape-reload-banner-light.png`.
- **Why major:** it breaks an owner-confirmed acceptance rule (R5, "never overlaps … banners") in every banner state at
  every width. On the recovery banners at 320 it sits on the main action.
- **Test gap:** `b8-audio.spec.ts:365` checks the pill only against the page pill (`:390-398`).
- **Fix:**
  - Hide the pill while `interruptedFor(notebookId)` or `startErrorFor(notebookId)` is set. `ResumeBannerFill`
    (`fills.tsx:94-113`) already computes this.
  - Or lift the pill above the banner stack.
  - Add an `@layout` check with each banner shown.

#### Rm1 (minor). The audio corner follows the raw dock preference, not the toolbar's real dock

- **Cause:** `fills.tsx:83` passes `toolbarPrefs.dock`, and `AudioEditorOverlay.tsx:52` adds `anchorTop` whenever it
  is `'bottom'`. But the toolbar docks at the bottom only in the three-island layout
  (`src/ui/toolbar/EditorChrome.tsx:377-381`).
- **Evidence:** with the dock preference set to bottom, the toolbar stays at the top at 320 and 507, yet the audio band
  still moves to the top.
  - At 320 the recording pill and the Recordings pill sit at y = 84, under the top toolbar (y 48 to 96). They overlap
    it by 12 pt (Recordings pill × toolbar 521 px²; every centre hit still works).
  - At 507 the band moves to the top-left below the toolbar. Nothing overlaps there, but the band has left the corner
    the spec gives it.
- **History:** present since B8; my first check missed it. The Recordings pill (R5) inherits it.
- **Fix:** pass the effective dock (`dock === 'bottom' && layout.layout === 'three-island'`) instead of the preference.

#### Rm2 (minor). After a B8 banner button, focus drops to the page body

- **Evidence:** after Dismiss, `document.activeElement` is `BODY` at every width (`focusAfterBannerDismiss`).
  - `SafetyBanner` has no focus handling.
  - `ResumeRecordingBanner.tsx:60-62` and `:204-209` clear the notice without moving focus. Resume and Try again
    unmount the banner the same way.
  - This fails WCAG 2.4.3 Focus Order for keyboard and switch users.
- **History:** present since B8 for S13. The fix round adds three more banners that behave the same way (reload,
  microphone blocked, microphone in use).
- **Fix:** after the action, move focus to a stable target: the mic button or Recordings pill, or the canvas.

#### Nits

- **Rn1. n3 is only partly fixed: the date never shows.**
  - `AudioPlayerBar.tsx:129-132` tests `typeof rec.createdAt === 'number'`. But `RecordingEntry.createdAt` is an
    `HlcTimestamp` `{ ms, counter }` (`src/model/notebook.ts:126`, `src/model/hlc.ts:15-18`), so the branch can never
    run. Menu items read "Recording 1 · 00:22" at every width, and no test covers the date.
  - Fix: `formatDate(rec.createdAt.ms)`, plus a test.
- **Rn2. Closing a player opened from the Recordings pill does not return focus to the pill.**
  - Focus goes to "Record audio" at 820, 1024, 1180 and 1366, and to "Notebook canvas" at 320 and 507.
  - Cause: `restoreFocusAfterClose` (`AudioPlayerBar.tsx:48-58`) runs before `audio.closePlayer()` (`:625-626`). The
    pill is not mounted at that moment, so the fallback skips it.
  - The test comment at `audioUi.test.tsx:507` says the pill gets focus, but the test checks only that the pill
    exists. Closing from More correctly returns focus to "More options".
  - Fix: restore focus after the player unmounts (for example in a layout effect in the overlay), and assert
    `toHaveFocus()`.
- **Rn3. Tab inside the recordings menu** moves between items and leaves the menu open (`menuOpenAfterTab` 1 at every
  width). The WAI-ARIA menu pattern closes the menu on Tab.
- **Rn4. The R1 reload banner is not announced.** It is `role=region` with no live region and no `announce` call
  (`resumeBannerAria.live` null). The microphone banners announce through `serviceRuntime.ts:244`, and S13 announces
  through its toast. A screen-reader user learns of the stopped recording only by finding the banner.
- **Rn5. A start failure right after Stop waits behind the Saved toast.**
  - The FIFO queue shows one toast at a time (`toasts.ts:60-109`). "Couldn't start recording" appears only after the
    8 s "Saved … Play" toast has gone. Until then, a failed tap on Record shows no feedback.
  - Seen in the slim and pro13 probes, where the M5 capture shows "Saved Recording 3 · 00:07".
  - Fix: let error toasts jump ahead of (or replace) an info toast.
- **Rn6. Spoken durations are hard-coded English.**
  - `formatSpokenDuration` (`src/features/audio/constants.ts:382-398`) and the "of" at `AudioPlayerBar.tsx:286` feed
    `aria-valuetext` and the background toast, but they bypass the strings catalogue.
  - Also, `readTapHintState()` reads `localStorage` on every render (`AudioPlayerBar.tsx:287`).
- **Rn7. Stale test titles and docs:**
  - `e2e/b8-audio.spec.ts:189` "…without S13 banner";
  - the S14/A12 test at `service.test.ts:448` "never raises S13 banner";
  - `audioUi.test.tsx:163` "±10s";
  - the comment at `audioUi.test.tsx:507`;
  - `docs/design/screens/06-audio.md:15` still gives the band as `bottom: 24 pt`; it is 76 pt, or 88 pt below 744 pt.
- **Rn8. Default names can now repeat.**
  - `serviceRuntime.ts:485-486` names a new recording `liveCount + 1`. Delete "Recording 1" of two, record again, and
    there are two "Recording 2" entries. With no date in the menu (Rn1), only the length tells them apart.
  - Fix: use one more than the highest "Recording N" among live recordings, or skip names already in use.

#### Test gaps and scope notes (not counted)

- **Delete drop:** no test covers dropping a stored notice when its notebook is deleted. The code prunes at boot only
  when the notebook is purged or gone (`serviceRuntime.ts:1143-1147`). A trashed notebook keeps its notice, which is
  harmless because the banner shows only inside that notebook and R1 says "trashed included".
- **CSS-only fixes:** M4 width, the n1 opaque menu and the Exception 1 layout are guarded only by E2E, and only for
  sizes, not overlaps.
- **Scope:** `docs/design/ia.md` §4.2 (the states matrix: S13 row changed, new S13b row) was edited outside the allowed
  "§8 audio rows and mic copy". The content matches R1. The coordinator can accept or revert it.
- **n8 (out of scope):** n8 is still open and now applies to all four B8 banners. Every banner covers the page pill
  (3,934 px², the page pill's centre blocked at every width).
- **Loading state:** in the reload state the banner appears while the editor is still opening. The toolbar is a
  10 pt sliver and a spinner shows (`webkit-1024` probe; `.shots/b8-uifix/webkit-portrait-m6-reload-banner-light.png`).
  This is transient and not B8's to fix.

### The shared ToastPill on other features' toasts (check 3)

I checked the shared toasts at 320 pt (`webkit-slim`) in light and dark. With the new layout, each one wraps inside
the pill, with a 16 pt icon and a 16 pt radius, and any action button stays inside the pill. Each toast sits 76 pt
from the bottom, and in the library nothing fixed lies under it (`fixedOverlaps` is empty).

| Toast | Owner | Size at 320 | Lines | Action | Screenshots |
|---|---|---|---|---|---|
| "Restored to Work" | library | 172×44 | 1 | none | `webkit-slim-library-restored-toast-light`, `-dark` |
| "Imported 1 notebook." with Open (the import summary) | B11v | 275.8×58 | 1 | Open, 70×44, inside the pill | `webkit-slim-b11v-imported-one-toast-light`, `-dark` |
| "Saved NotEnoughNotes-Backup-2026-12-08.nenbackup" | B11v | 280×52 | 2, broken after "Backup-" | none | `webkit-slim-b11v-backup-saved-toast-light` |
| "Couldn't import "Lecture notes from the autumn term (damaged copy).nen" — the file appears damaged or unsupported." (`state.importError`, `backupJobs.ts:269`) | B11v | 280×90 | 4 | none | `webkit-slim-import-damaged-toast-light`, `-dark` |

- **Rendering:** in the headless WebKit shots, the card text behind the toast shows faintly through the glass. The
  glass tokens are unchanged since `3c97491`, so this is not part of the fix round.
- **B3e (elements):** not in train 9 or on this branch. It is on `Kav-1n/b3e-elements` (`83f189e`), still in review, so
  I could not run it. Its diff sends its toasts through the same queue and ToastPill:
  - `Saved "{name}" to Elements` with Rename, or a longer "… Ink and shapes only; other items were skipped." with
    Rename;
  - `Deleted "{name}" from Elements` with Undo;
  - "Could not stamp element on this page." and two danger toasts for the element limits.

  After composition they get the same 76 pt offset, so in the editor they also sit in B8's band (RM1). Their layout at
  320 pt is **(unverified)**. B3e's review or the composed train should check them.
- **`e2e/u1-geometry.spec.ts` on `chromium-landscape`:** 5 passed (see below).

### Checks run (all on `a6b61a9`, port 5890, `. scripts/env.sh` first)

| Check | Result |
|---|---|
| `npm run build:e2e` | exit 0 |
| `npm run build` | exit 0 |
| `npm run check:bundle` | PASS. Library entry 189.6 KB gz (train 9: 189.5). Editor chunk 185.9 KB (183.7, so +2.2). Precache 6.15 MB |
| `npm run check:dist` | passed (321 files, CSP OK) |
| `npm run typecheck` | 4 projects passed |
| `npm run lint` | exit 0 |
| `npx vitest run --maxWorkers=2` on the 11 audio, overlay and status test files the round touches | 11 files, 62 tests passed |
| `e2e/b8-audio.spec.ts`, `chromium-landscape` | 6 passed (59.7 s) |
| `e2e/b8-audio.spec.ts`, `webkit-landscape` | 6 passed (1.8 m) |
| `e2e/b8-audio.spec.ts`, `webkit-portrait` | 6 passed (1.2 m) |
| `e2e/b8-audio.spec.ts`, `webkit-slim`, `-split`, `-1024`, `-pro13` (the 3 `@layout` tests) | 3 passed on each (55.1 s, 44.7 s, 46.2 s, 55.2 s) |
| `e2e/u1-geometry.spec.ts`, `chromium-landscape` | 5 passed (16.9 s) |
| Throwaway probe spec on slim (toasts only), portrait, landscape, split, 1024 and pro13 | all passed; the probes and screenshots are listed below |
| Throwaway probe on `webkit-slim`: B11v backup export, then the import summary toast | 1 passed (33.1 s) |
| `git merge-tree --write-tree Kav1n/train-9-stage a6b61a9` (train 9 now `63cc156`) | clean, tree `dfb7c888` |

- **Run settings:** Playwright ran one spec per command, one run at a time, with
  `E2E_PORT=5890 E2E_WORKERS=2 nice -n 10 npx playwright test <spec> --project=<p> --workers=2`.
- **Strings:** 28 audio keys added (38 → 66), none removed. `src/ui/strings/editor.ts` now has about 385 keys, so
  re-run typecheck after composition (TS2590 risk). `audio.micDenied` now carries the Safari copy.

**Taking each fix out (each file restored afterwards):**

| Change | Result |
|---|---|
| `serviceRuntime.ts` taken out | 4 tests fail: A14 and M2/R2/R3 (no `startErrorFor`), M5/R4/n3 (rejects instead of resolving), S14/A12 boot recovery ("expected null to match object") |
| M5 track-stop loop removed | `service.test.ts:163` fails ("expected false to be true") |
| `runBootRecovery` forced to always continue | `service.test.ts:448` fails |
| `persistInterruptedPrompts` made a no-op | `service.test.ts:448` fails ("expected undefined to be true") |
| `ResumeRecordingBanner.tsx` taken out | `audioUi.test.tsx:409` fails |
| `AudioPlayerBar.tsx` taken out | `audioUi.test.tsx:163` and `:409` fail |
| `RecordingPill` and `FocusRecordingBadge` taken out | 2 tests fail |
| `replay.ts` taken out | `replay.test.ts:629` fails ("expected [] to have a length of 1") |
| `GlobalRecordingPill` and its fill taken out | `GlobalRecordingPillFill.test.tsx` fails |
| `Dialog.tsx` taken out | `overlays.test.tsx:318` fails |
| `AudioEditorOverlay.tsx` taken out | `audioUi.test.tsx:409` fails ("Unable to find nen-recordings-pill") |
| n9 step changed from 5 s to 10 s | `audioUi.test.tsx:163` fails |
| `ToastPill.tsx` and `Overlays.module.css` taken out | every unit test passes (the layout is guarded only by E2E) |

**Probe numbers not quoted above:**
- Steady playback: 60 to 67 mutations in the bar per 2 s, and 0 `getBoundingClientRect` calls.
- axe is clean in every state probed, in light and dark: pills, player, menu, all banners, the help sheet and the
  toasts.
- With the M5 mock, the probes logged no page errors (`m5.newErrors` empty).

### Screenshots inspected

- **Mine, in `.shots/b8-recheck1/`:** 309 PNGs and 13 probe files (`webkit-<layout>-probe.json`,
  `webkit-<layout>-toasts-probe.json`, `webkit-slim-import-summary-probe.json`). I read every probe and looked at
  these PNGs:
  - slim: `resume-banner-light`, `s13-with-toast-light`, `m5-start-failed-light`, `dock-bottom-saved-toast-light`,
    `import-damaged-toast-light`, `library-restored-toast-dark`, `b11v-imported-one-toast-light`,
    `b11v-imported-one-toast-dark`, `b11v-backup-saved-toast-light`;
  - portrait: `toast-with-player-light`;
  - landscape: `reload-banner-light`, `player-menu-light`, `player-playing-dark`;
  - split: `s13-with-toast-light`, `quota-toast-light`, `not-saving-warning-light` (the last from the B8 spec's own
    run);
  - 1024: `quota-toast-light`;
  - pro13: `recordings-pill-light`.
- **The fixer's, in `.shots/b8-uifix/`:** `webkit-portrait-not-saving-warning-light`,
  `webkit-slim-recordings-pill-light`, `webkit-portrait-m6-reload-banner-light` and `webkit-slim-mic-help-sheet-dark`.
- **My first check's:** `.shots/b8-ui-check/webkit-slim-resume-banner-light.png`, for comparison.

### Ready-to-paste KNOWN_ISSUES lines (findings below major)

```
- B8 (Rm1): the audio corner follows the raw toolbar dock preference; with "bottom" set at 320/507 pt (toolbar still on top) the recording and Recordings pills move to the top and overlap the toolbar by 12 pt at 320 (`src/app/editor/audio/fills.tsx:83`, `AudioEditorOverlay.tsx:52`; real dock rule `EditorChrome.tsx:377-381`).
- B8 (Rm2): after Dismiss, Resume or Try again on a B8 banner, keyboard focus drops to <body> (WCAG 2.4.3; `ResumeRecordingBanner.tsx:60-62`, `:204-209`).
- B8 (Rn1): the recordings menu never shows the date: `AudioPlayerBar.tsx:129-132` treats `createdAt` (an HlcTimestamp) as a number.
- B8 (Rn2): closing a player opened from the Recordings pill sends focus to Record audio or the canvas, not the pill (`AudioPlayerBar.tsx:48-58`, `:625-626`).
- B8 (Rn3): Tab inside the recordings menu leaves the menu open (WAI-ARIA menu pattern closes it).
- B8 (Rn4): the R1 reload banner is not announced to screen readers (no live region, no announce call).
- B8 (Rn5): a start failure right after Stop is shown only after the 8 s Saved toast (FIFO toast queue, `src/app/status/toasts.ts`).
- B8 (Rn6): `formatSpokenDuration` and the "of" in the scrubber's aria-valuetext are hard-coded English (`src/features/audio/constants.ts:382-398`, `AudioPlayerBar.tsx:286`).
- B8 (Rn7): stale test titles and docs (`e2e/b8-audio.spec.ts:189`, `service.test.ts:448`, `audioUi.test.tsx:163`, `:507`; `06-audio.md:15` "bottom: 24 pt").
- B8 (Rn8): default recording names can repeat after a delete (`serviceRuntime.ts:485-486` uses live count + 1).
- B8: the iPadOS/Safari microphone paths in the How to fix sheet are unverified on a device.
- B8 (n8, deferred): every B8 banner (resume, reload, microphone in use, microphone blocked) covers the page pill.
```

## Re-check 2 (2026-12-09, claude-opus-5-5)

VERDICT: FIX NEEDED

**Counts (new findings in this re-check):** 0 blocker · 0 major · 4 minor · 3 nit.
- **Product:** every round 2 item is fixed. At every width I probed, once the layout had settled, no toast covers the
  recording pill, Pause, Stop, the player, the Recordings pill, a B8 banner, the page pill or a toolbar docked at the
  bottom. The Recordings pill hides under every banner I could raise. R1 to R5 and both shared-UI exceptions are met;
  R5 now includes "never overlaps toasts or banners". One edge is left: Settings opened over the editor keeps the
  editor's clearance, so a toast there floats higher than usual (Rt7, nit).
- **Why FIX NEEDED:** the four minors are tests that the 23:57 UTC ruling made part of the fix, and they are missing or
  test the wrong code: RM1's required `@layout` checks (Rt1), one RM2 check per banner (Rt2), any test for Rm1 (Rt3), and
  `toHaveFocus()` on the app's Rm2 path (Rt4). Rt1 is shown by a mutation: removing the reset on unmount leaves every B8
  E2E test green. The next round is test-only, apart from folding one duplicate helper (Rt5) and the Settings edge
  (Rt7).

- **What:** re-check 2 of B8 UI fix round 2 by gemini-4-neon. I checked it against re-check 1's findings and the
  coordinator rulings of 2026-12-08 23:57 UTC (RM1, RM2, Rm1, Rm2, the in-scope nits, the `ia.md` acceptance, "each new or
  changed test fails on `48b5571`").
- **Checker:** Antigravity, Claude Opus 5.5 (a different model family from the author), task `task_45859972f2b0`.
- **Code checked:** `0fcb6c8` on `Kav-1n/b8-uifix`. That is two code commits (`7467430`, `9c137bf`) and the note commit
  `0fcb6c8` on top of `48b5571`: 17 files, one of them new (`src/features/audio/ui/bottomClearance.ts`).
- **Report only:** no product or test code changed.
  - The throwaway probe spec `e2e/zz-b8-recheck2.spec.ts` was deleted before this commit.
  - Every temporary revert and mutation was restored, and `dist-e2e` was rebuilt clean afterwards. `git status` showed
    nothing but this note.
  - Screenshots, probe JSON and probe logs are in `.shots/b8-recheck2/`, which git ignores.

### Summary for Kavin

Round 2 fixed both problems at the bottom of the screen.
- **Toasts no longer cover anything.** A toast now rises so that it sits 8 pt above whatever is at the bottom: the
  recording pill, the player, the Recordings pill, an audio banner, or a toolbar docked at the bottom. I measured this at
  seven widths from 320 to 1366 pt, in Chromium and WebKit, while rotating the iPad, with the toolbar docked at the top
  and at the bottom, and while banners came and went under a toast. In the Library, toasts stay where they were. One
  small gap: if you open Settings from inside a notebook (for example from the sync popover), a toast there floats as
  high as it would in the notebook.
- **"Storage is full" is now a banner.** It stays while storage is full and has Dismiss. The recording pill, still
  saying "Not saving", sits above it, and Pause and Stop stay usable.
- **The Recordings pill steps aside** while an audio banner shows, and comes back when the banner goes.
- **The small things are fixed too:** the recordings menu shows the date ("Recording 1 · 00:11 · Dec 9, 2026"), focus
  goes somewhere sensible after a banner button or after closing the player, Tab closes the menu, the reload banner is
  read out by screen readers, and default names no longer repeat.

What is missing is tests, not behaviour. You asked for specific automated checks so these bugs cannot quietly come
back, and several are not there:
- nothing checks a toast against the recording pill, Pause or Stop, or against four of the five audio banners;
- if the line that resets the toast position when you leave the editor were deleted, every audio test would still
  pass, and Library toasts would then float 52 pt too high;
- the "Recordings pill steps aside" check covers one banner of five;
- nothing tests the Split View dock fix, and the focus test exercises a copy of the code that the app never runs.

That is a small round, almost all tests.

### Item-by-item

"Failure confirmed" means I took the fix out of the working tree (the file as at `48b5571`) or changed one line, ran the
named test, saw it fail for the right reason, and restored the file. Unit tests are in `src/features/audio/`,
`audioUi.test.tsx` is in `src/features/audio/ui/`, and E2E line numbers are in `e2e/b8-audio.spec.ts`. "Probe" is my
throwaway spec on `chromium-landscape` at 320×800, 507×1180, 744×1133, 820×1180, 1024×768, 1180×820 and 1366×1024, and on
`webkit-portrait` at 320×800, 820×1180 and 1180×820; the WebKit numbers match Chromium's to within 1 pt, apart from one
short lag after a resize (see "Checked and not a finding").

| Item | Fixed? | Test | Failure confirmed? | Runtime evidence |
|---|---|---|---|---|
| RM1 toasts clear the bottom chrome; quota warning becomes a banner | Yes. Tests incomplete (Rt1) | Unit `service.test.ts:784` (quota → banner, no toast), `:873` (write error → banner). E2E `:638-655` (quota banner and copy, no toast, pill above banner), `:679-686` (toast vs S13 banner, inside `if (toast.count() > 0)`), `:693-697` (Saved toast vs Recordings pill), `:700-713` (toast vs scrubber and Play/Pause, inside `if (toast.count() > 0)`), `:719-778` (toolbar docked at the bottom, ≥ 1024) | Yes. `serviceRuntime.ts` taken out: `:784` and `:873` fail (`rt?.savingWarningFor is not a function`). Clearance never published (`bottomClearance.ts:45` `> 0` → `< 0`): E2E `:684` fails (toast bottom 744 > banner top 739). Reset on unmount removed (`AudioEditorOverlay.tsx:148`): all 6 B8 tests pass, so nothing guards it (Rt1) | Probe: 0 px² overlap and every vertical gap ≥ 8 pt, at every size, against the recording pill (8), Pause and Stop (10 at 320/507, 12 at ≥ 744), the scrubber, Play/Pause and tap hint (8 to the player), the Recordings pill (8), the quota and mic-blocked banners (8 to the banner or to the pill above it), the page pill and the toolbar docked at the bottom (8 at 744–1366). Quota banner: stays while writes fail, copy kept, Dismiss works, the pill keeps "Not saving", Pause and Stop hit-test as themselves above the banner |
| RM2 Recordings pill hides under every B8 banner | Yes. Tests incomplete (Rt2) | Unit `audioUi.test.tsx:537`; E2E `:678` (S13 only) | Yes. `!bannerActive` → `true` at `AudioEditorOverlay.tsx:72`: `:537` fails ("expected `<button>` to be null") | Hidden with the mic-blocked banner at all 7 widths (probe E) and back as "Recordings, N" after Dismiss (E2). Hidden with S13 (E2E `:678`) and with the reload banner (probe H6 on both engines, at 1180×820 and 820×1180; back after Dismiss, H7). Quota is moot: the pill never shows while recording |
| Rm1 effective dock | Yes. No test (Rt3) | None | n/a | Dock set to bottom at 320 and 507: the toolbar stays on top, the recording pill stays in the bottom corner and the toast sits 8 pt above it (clearance 68 px, the same as with the top dock). At 744–1366 the toolbar docks at the bottom, the audio corner moves to the top and the toast sits 8 pt above the toolbar |
| Rm2 focus after a banner action | Yes. The test misses the app path (Rt4) | Unit `audioUi.test.tsx:571`; E2E `:502-509`, `:526-533` (`not.toBe('BODY')`) | Partly. `ResumeRecordingBanner.tsx` taken out: `:571` fails. But it exercises `restoreFocusAfterAudioBanner` (`ResumeRecordingBanner.tsx:21-27`, `:87-93`), which the app never reaches; the app path is `fills.tsx:36-41`, `:157-162` | Quota Dismiss: Record audio at ≥ 744; the canvas at 320 and 507 (Record audio sits in More and the Recordings pill hides while recording). Mic Dismiss: Record audio at ≥ 744; the Recordings pill at 320 and 507. Reload-banner Dismiss: Record audio at 1180×820 and 820×1180 (probe H7). The order matches the ruling everywhere |
| Rn1 date in the menu | Yes | `audioUi.test.tsx:373` | Yes. `AudioPlayerBar.tsx` taken out: "expected 'Lecture 1 · 01:00' to match /· \d{2}:\d{2} · .+\d{4}/" | "Recording 1 · 00:11 · Dec 9, 2026" (`webkit-slim-player-menu-light`) |
| Rn2 focus back to the pill | Yes | `audioUi.test.tsx:520`; E2E `:450-456` (`toBeFocused`) | Yes. `AudioEditorOverlay.tsx` taken out: `:520` fails (focus on body) | After Close, focus is on the Recordings pill at all 7 widths (probe D2) |
| Rn3 Tab closes the menu | Yes | `audioUi.test.tsx:377` | Yes. Tab branch removed: "expected `<div role=menu>` to be null" | Unit only. The branch closes without `preventDefault`, so focus moves on |
| Rn4 reload banner announced | Yes | `service.test.ts:538` | Yes. `serviceRuntime.ts` taken out: "expected false to be true" | `deps.announce` runs for the stored reload notice at boot |
| Rn7 stale titles and docs | Yes | n/a | n/a | `06-audio.md:15` gives 76/88 pt and the 8 pt lift; the titles at E2E `:189`, `service.test.ts:448` and `audioUi.test.tsx:163` are current |
| Rn8 no repeated names | Yes | `service.test.ts:1238` | Yes. `serviceRuntime.ts` taken out: `['Recording 2', 'Recording 2']` | Next free number above the highest English "Recording N", then skips names in use |
| Rn5, Rn6 kept as KNOWN_ISSUES lines | Accurate | n/a | n/a | Rn5: `audio.startFailed` (`serviceRuntime.ts:256`) and Saved (`:809`) both last 8 s (`constants.ts:22`); the queue is FIFO (`src/app/status/toasts.ts:50`, `:60`, `:92`, `:109`). Seen live: at 820 a "Saved Recording 10" toast was still up after Recording 11 was saved. Rn6: `constants.ts:384` and the "of" at `AudioPlayerBar.tsx:300` (`aria-valuetext` `:505`). The lines would be more useful with these line numbers |
| `ia.md` §4.2 | Accepted (ruling 6) | n/a | n/a | Not touched in round 2 |
| Scope | Met | n/a | n/a | All 17 files are on the round 1 list or are the RM1 mechanism (`bottomClearance.ts`, one line of `Overlays.module.css`, `Audio.module.css`) |
| R1 | Met | As M6 (re-check 1) | Not re-run | Unchanged in round 2 apart from Rn4. B8 E2E passes on 6 projects (`chromium-landscape` and 5 WebKit ones), including the boot-recovery test `:189` |
| R2 | Met | As M1, M2 | Not re-run | Copy and How to fix unchanged (mic-blocked banner in `chromium-landscape-r2-320-mic-banner-with-toast-light`) |
| R3 | Met | As M3 | Not re-run | Errors still ≥ 8 s; the quota warning is now a banner, so it no longer times out at all |
| R4 | Met | `service.test.ts:163` | Not re-run | Unchanged |
| R5 | Met | `audioUi.test.tsx:537`; E2E `:365`, `:678`, `:693-697` | As RM2 | "Never overlaps toasts or banners" now holds at runtime (RM1, RM2 rows); the guards are partial (Rt1, Rt2) |
| Exception 1 ToastPill | Met | E2E `:564-566` (toast geometry at 320) | n/a | `ToastPill.tsx` untouched. The only shared change is `.toast` `bottom` gaining `+ var(--nen-editor-bottom-clearance, 0px)` (`Overlays.module.css:381-385`). Library toast 76 pt from the bottom after leaving the editor (probe H1). Settings opened over the editor keeps the editor's clearance: with the player open the toast sat 194 pt from the bottom instead of 76 (probe H3, Rt7) |
| Exception 2 Dialog props | Met | `src/ui/overlays/overlays.test.tsx:318` | n/a | `Dialog.tsx` not touched in round 2; the test passes |

### New findings

Same severity scale as above. Overlaps are in px² of CSS pixels; "gap" is the element's top minus the toast's bottom.

#### Rt1 (minor). RM1's required `@layout` checks are only partly there, and the reset is unguarded

The ruling required checks of a toast against the pill, Pause, Stop, the scrubber, Play/Pause and each banner at 320,
507, 820 and 1180 (plus 1024 for Stop), and against the toolbar docked at the bottom at 1180. What exists:
- **Missing:** a toast against the recording pill, Pause or Stop, at any width (none at 1024 for Stop either). A toast
  against the mic-blocked, mic-in-use, reload or quota banners: the quota step asserts that no toast shows (`:646`),
  then checks only the pill against the banner.
- **Conditional:** the S13 check (`:680`) and the scrubber and Play/Pause checks (`:703`) run only
  `if ((await toast.count()) > 0)`. If the toast stops appearing, the checks are skipped and the test still passes.
- **Too loose:** every check allows the toast to touch the element (`≤ top + 1`). The ruling's 8 pt gap is not asserted
  anywhere.
- **Reset unguarded:** with `setAudioOverlayBottomTop(0)` removed from the overlay's cleanup (`AudioEditorOverlay.tsx:148`),
  all 6 B8 E2E tests pass on `chromium-landscape`. In the product, leaving the editor with the Recordings pill showing
  would then leave `--nen-editor-bottom-clearance` at 52 px, and every Library and Settings toast would sit 52 pt too
  high. Nothing checks that Library or Settings toasts stay at 76 pt.
- **What does guard RM1:** with the clearance never published, `:684` fails (S13). So one conditional check is the only
  tripwire for the whole mechanism.
- **Fix:** unconditional `@layout` checks at the ruled widths that assert a gap of at least 8 pt (toast vs recording
  pill, Pause, Stop, scrubber, Play/Pause, each banner); a check that a toast in the Library and in Settings sits 76 pt
  from the bottom after leaving the editor with the pill showing.

#### Rt2 (minor). RM2 is checked for one banner of five

- The ruling asked for one `@layout` check per banner. Only S13 has one (`:678`). Mic blocked, mic in use, the reload
  banner and quota have none.
- The unit test (`audioUi.test.tsx:537`) passes `bannerActive` straight into `AudioEditorOverlay`. Nothing tests the
  `hasBanner` derivation in `AudioOverlayFill` (`fills.tsx:60`), which is where a banner could be forgotten.
- Runtime is right (RM2 row). Fix: assert `toHaveCount(0)` on `nen-recordings-pill` while each banner shows, and
  `toBeVisible()` after it goes.

#### Rt3 (minor). Rm1 has no test

- `isThreeIsland` and `effectiveDock` (`fills.tsx:87-89`) match the toolbar's rule (`rows.ts`, `EditorChrome.tsx:377-381`),
  and the probe shows the right result at 320 and 507. But no unit test renders `AudioOverlayFill`, and the bottom-dock
  E2E runs only at ≥ 1024 (`:721`). Taking the fix out would pass every test, against ruling 7.
- Fix: at 320 or 507 with the dock set to bottom, assert that the recording pill stays below the page's vertical middle
  and does not overlap the toolbar.

#### Rt4 (minor). The Rm2 test checks code the app never runs, and the E2E only checks "not BODY"

- The app restores focus in `ResumeBannerFill` (`fills.tsx:36-41`, `:157-162`): Record audio, then the Recordings pill,
  then `main[tabindex]`. `ResumeRecordingBanner.tsx:21-27` and `:87-93` hold a copy, `restoreFocusAfterAudioBanner`, but in
  the app the fill returns `null` and unmounts the banner first, so the copy never runs.
- `audioUi.test.tsx:571` tests the copy. E2E `:509` and `:533` assert only `not.toBe('BODY')`, so focus landing on any
  wrong element passes. The ruling asked for `toHaveFocus()` on the right target.
- Fix: in E2E, `toBeFocused()` on Record audio at ≥ 744 and on the Recordings pill (or the canvas while recording) at
  320; test the fill rather than the banner in unit tests.

#### Nits

- **Rt5. Two focus helpers.** `restoreFocusAfterAudioBanner` (`ResumeRecordingBanner.tsx:21-27`) duplicates
  `restoreFocusAfterBanner` (`fills.tsx:36-41`). The two target lists can drift; keep one.
- **Rt6. The docked toolbar's top is a constant.** `BOTTOM_DOCK_TOOLBAR_TOP_PX = 76` (`fills.tsx:34`, "24 + 52") is
  correct today (the toast sits 8 pt above the toolbar at 744–1366), but unlike the banner and the overlay it is not
  measured, so a change to the toolbar's height or offset would silently break RM1 for the docked toolbar.
- **Rt7. Settings over the editor keeps the editor's clearance.** Settings renders over the editor, which stays mounted
  and inert behind it (`src/app/router/router.ts:44`), so the overlay never unmounts and its reset never runs.
  - Probe H3 (player open, `#/settings`; `chromium-landscape` at 1180×820 and `webkit-portrait` at 820×1180):
    `--nen-editor-bottom-clearance` stayed 118 px, and the toast sat 194 pt from the bottom instead of 76, over Settings
    content.
  - Users get there from the editor: the document pill's sync chip (`SyncChipFill.tsx:43`) or the More row
    (`SyncStatusRowFill.tsx:27`) opens the sync popover, whose Sync settings button (`SyncPanel.tsx:205-211`) opens
    Settings → Sync.
  - Settings has no bottom chrome to protect, so the toast just floats higher than usual: 52 pt with the Recordings pill,
    66 to 118 with the player (without and with its tap hint), up to 226 with the player at 320.
  - Fix: publish the clearance only while the editor is the active route, and add this case to Rt1's Library and
    Settings check.

#### Checked and not a finding

- **Portrait flake.** `e2e/b8-audio.spec.ts` on `webkit-portrait` with `--repeat-each=3` through the server queue: 18 of
  18 passed (5.8 min). The fixer's one failure (`Cannot load blob:` on the first run, `B8-uifix.md:161`) did not recur,
  and its trace is gone. It is a test flake, not a race that can lose audio: recorded audio is written as 1 s chunks to
  IndexedDB, and blob URLs are only made for playback (`player.ts:260`, revoked at `:126`). The fixture fails a test on
  any unexpected `console.error` (`e2e/support/test.ts:109-115`), which is how a WebKitGTK media message can fail it.
  The cause stays **(unverified)**.
- **Train 9.** `git merge-tree --write-tree Kav1n/train-9-stage 0fcb6c8` (train 9 now `c8ac422`) is clean, tree
  `f7bebf9`. Round 2 adds no string keys (nothing under `src/ui/strings`, and every `t()` key in added lines already
  existed), so no new TS2590 risk.
- **Toasts move up whenever the Recordings pill shows**, even at ≥ 744 where the centred toast and the corner pill do not
  overlap (toast 128 pt from the bottom instead of 76). That is the single mechanism the ruling asked for, and the toast
  stays clear of the page; not a finding.
- **Scope note (not counted, unverified):** `ResumeRecordingBanner` measures its own wrapper, not the whole banner stack.
  A non-B8 banner stacked above a B8 banner could still meet a toast. Toasts and non-B8 banners were outside the ruling.
- **n8 (deferred, still open):** every B8 banner, the quota banner included, covers the page pill (`pagePill` hit-test
  false in probe C and E at every width).
- **WebKit lags after a resize to 320 with the tap hint (not counted, unverified on a device).** With the player, its tap
  hint and a toast up, 744×1133 → 320×800:
  - Chromium had the new clearance (226 px) within 0.4 s.
  - WebKit still had 118 px at 0.4 s, so the toast overlapped the player's top row (recording menu, speed, Close) by
    100 pt (16,240 px²; Play/Pause and the scrubber still hit-tested as themselves). It had 226 px by 1.5 s. Without the
    tap hint, WebKit was right at 0.4 s (174 px).
  - The overlay re-measures on `resize` and through a `ResizeObserver` (`AudioEditorOverlay.tsx:111-149`), and the WebKit
    runs were under `nice -n 10` on a loaded server. So I count it as a short lag during a Split View resize, not a
    finding.
  - New `@layout` checks made right after a viewport change should poll (`expect.poll`) rather than read once, or they
    will flake on WebKit.
- **The first WebKit probe's stall was a test-helper race, not a product bug.** `startToolbarRecording`
  (`e2e/support/audio.ts:398-406`, not changed in round 2) checks `isVisible()` once; if Record audio is not visible yet,
  it opens More and clicks a `menuitem` with no timeout. Right after the viewport went back to 820, the toolbar had not
  re-laid out (Record audio appeared 199 ms later in the re-run), so it waited for a More item that the 820 layout does
  not have, until I stopped it. New multi-width tests (Rt1, Rt3) that call it right after `setViewportSize` can hang the
  same way; they should wait for the toolbar first.
- **Glass toast over page text in WebKit.** At 320 the toast now sits over the page's "Add new page" area. In the WebKit
  shots (`webkit-portrait-r2-320-quota-banner-dark`, `webkit-portrait-r2-rot-320-player-taphint-toast-light`) the text
  under the toast and the tap hint shows through; Chromium blurs it (`chromium-landscape-r2-320-quota-banner-dark`). The
  glass style (`--glass-bg` at 0.87–0.93 alpha plus `backdrop-filter`, `src/design/tokens.css:101-102`, `:470-471`) is
  unchanged, so the test WebKit probably does not render the blur **(unverified)**. Not a B8 finding; worth a look on a
  device.

### The clearance mechanism (check 3)

- **Published only while bottom chrome shows.** No recordings and no pill: no variable (320 idle). Recordings pill: 52 px
  (64 at 320/507). Recording pill: 60 px (68). Player with the tap hint: 118 px (226 at 320, where the player wraps to
  three rows). Quota banner: 74–75 px (139–140 at 320, where the banner wraps to three lines). Mic banner: 26–27 px (100
  at 320). Toolbar docked at the bottom: 8 px.
- **The right parts.** It takes the highest of the banner top, the overlay top and the docked toolbar top
  (`bottomClearance.ts:39-42`), and the overlay itself rises above the banner, so the stack is counted once. The toast
  lands 8 pt above the topmost part in every probe state.
- **Rotation and width changes.** With the player and a toast up, 820×1180 → 1180×820 → 744×1133 → 320×800 kept the
  toast 8 pt above the player each time: clearance 66, 66, 66 and 174 px without the tap hint, and 118, 118, 118 and
  226 px with it. The one exception was WebKit with the tap hint: at 0.4 s after the change to 320 the toast still
  overlapped the player, and by 1.5 s it was 8 pt above it (see "Checked and not a finding").
- **Dock.** Docked bottom: 8 px; back to top: 52 px (64 at 320/507) at once.
- **Banners under a toast.** A mic banner raised under a showing toast moved it up (140 → 177 pt from the bottom at
  320), and Dismiss moved it back to 140. Starting a recording under a showing toast moved it from 140 to 144.
- **Reset.** Library after the editor with the player open: no variable, toast 76 pt from the bottom (H1,
  `chromium-landscape-r2-library-toast-after-editor-light`). Back in the editor the player was still open (it stays
  open across routes) and the variable was 118 px again (H2). Settings over the editor: still 118 px, toast 194 pt from
  the bottom (H3, Rt7). After a reload: 52 px with the Recordings pill (H5). After a reload mid-recording, with the
  reload banner: 28 px (H6), and 52 px after Dismiss (H7). These are the `chromium-landscape` numbers at 1180×820;
  `webkit-portrait` at 820×1180 gave the same, except 15 px with the reload banner (its top 83 pt from the bottom there,
  96 at 1180).
- **Two toasts in a row:** not probed separately. Every `.toast` reads the same root variable, so the next toast in the
  queue lands in the same place.

### Checks run (all on `0fcb6c8`, port 5890, `. scripts/env.sh` first)

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 (57 s) |
| `npm run lint` | exit 0 (222 s) |
| `npx vitest run --maxWorkers=2 src/features/audio src/app/audio src/app/editor/audio src/ui/overlays src/ui/status src/ui/strings` | 11 files, 63 tests passed |
| `npm run build` | exit 0 |
| `npm run check:bundle` | PASS. Initial JS 189.6 KB gz (≤ 200), editor chunk 186.5 KB (≤ 250; re-check 1: 185.9). Precache 6.15 MB, 317 files |
| `npm run check:dist` | passed (321 files, CSP OK) |
| `npm run build:e2e` | exit 0 (and again, clean, after the mutations) |
| `e2e/b8-audio.spec.ts`, `chromium-landscape` | 6 passed (1.3 min) |
| `e2e/b8-audio.spec.ts`, `webkit-landscape` | 6 passed (3.5 min) |
| `e2e/b8-audio.spec.ts`, `webkit-portrait`, `--repeat-each=3`, through `ci-slot.sh` | 18 passed (5.8 min) |
| `e2e/b8-audio.spec.ts`, `webkit-slim`, `-split`, `-1024` (the 3 `@layout` tests) | 3 passed on each: `webkit-slim` (1.7 min), `webkit-split` (55.7 s), `webkit-1024` (1.0 min) |
| `e2e/u1-geometry.spec.ts`, `chromium-landscape` and `webkit-slim` | 5 passed (20.9 s); 1 passed (23.3 s) |
| Throwaway probe, `chromium-landscape` (7 sizes, dock, rotation, reset) | Full run: every size, dock and rotation step had 0 px² overlap and gaps ≥ 8 pt; it then failed at H2 on a mistake in my probe (it expected the Recordings pill, but the player stays open across routes). Reset-only re-run: passed (19.2 s, H0–H7). Rotation re-run with the tap hint: passed (11.6 s), 8 pt gaps at every step (226 px at 320) |
| Throwaway probe, `webkit-portrait` (320, 820, 1180, dock, rotation, reset) | Full run: every size, dock and rotation step matched Chromium to within 1 pt; it then stalled at H0 on a helper race and I stopped it after 5 min (exit 130). Rotation and reset re-run: passed (41.5 s), H0–H7 as in Chromium. Timed rotation re-run: passed (18.7 s), with the 0.4–1.5 s lag at 320 (both under "Checked and not a finding") |
| `git merge-tree --write-tree Kav1n/train-9-stage 0fcb6c8` | clean, tree `f7bebf9` |

- **Run settings:** one spec per command, one Playwright run at a time on port 5890, `--workers=2` (the probes 1),
  WebKit under `nice -n 10`, `--retries=0`. The portrait repeat run went through the shared queue.

**Taking each fix out (each file restored afterwards):**

| Change | Result |
|---|---|
| `serviceRuntime.ts` as at `48b5571` | 4 tests fail: `service.test.ts:538` Rn4 ("expected false to be true"), `:784` and `:873` RM1 (`rt?.savingWarningFor is not a function`), `:1238` Rn8 (`['Recording 2','Recording 2']`) |
| `AudioPlayerBar.tsx` as at `48b5571` | `audioUi.test.tsx:373` Rn1 fails (no date) |
| Rn3 Tab branch removed | `audioUi.test.tsx:377` fails (menu still open) |
| `AudioEditorOverlay.tsx` as at `48b5571` | `audioUi.test.tsx:520` Rn2 fails (focus on body) |
| RM2: `!bannerActive` → `true` (`AudioEditorOverlay.tsx:72`) | `audioUi.test.tsx:537` fails |
| `ResumeRecordingBanner.tsx` as at `48b5571` | `audioUi.test.tsx:571` Rm2 fails (focus not on Record audio) |
| RM1-a: clearance never published (`bottomClearance.ts:45`), E2E on `chromium-landscape` | 1 failed, 5 passed: `:684` (toast bottom 744 > S13 banner top 739) |
| RM1-b: no reset on unmount (`AudioEditorOverlay.tsx:148`), E2E on `chromium-landscape` | 6 passed: unguarded (Rt1) |

### Screenshots inspected

- **Mine, in `.shots/b8-recheck2/`:** 225 PNGs and 12 probe files: a JSON file and a log for each probe run (full,
  reset-only and rotation runs on Chromium; full, rotation-and-reset and timed rotation runs on WebKit). I read all the
  probe output and looked at these PNGs:
  - `chromium-landscape-r2-320-quota-banner-light`: banner at the bottom with its copy and Dismiss, the recording pill
    ("00:01 Not saving", Pause, Stop) above it, the Saved toast above the pill;
  - `chromium-landscape-r2-320-toast-while-recording-light`: toast, recording pill and page pill stacked with clear gaps;
  - `chromium-landscape-r2-320-mic-banner-with-toast-light`: toast 8 pt above the mic-blocked banner, no Recordings
    pill;
  - `chromium-landscape-r2-820-toast-with-player-light`: toast 8 pt above the full-width player, page pill below;
  - `chromium-landscape-r2-dock-1180-dock-bottom-toast-light`: toast above the bottom toolbar, Recordings pill moved
    under the document pill;
  - `chromium-landscape-r2-library-toast-after-editor-light`: Library toast at its usual place;
  - `webkit-slim-player-menu-light`: the menu item with the date;
  - `webkit-portrait-r2-320-quota-banner-dark`: the same stack in the dark theme, with the page's "Choose template…"
    label showing through the glass toast (see "Checked and not a finding");
  - `webkit-portrait-r2-dock-320-dock-bottom-toast-light`: dock set to bottom at 320, the toolbar still on top (Rm1),
    the Recordings pill ("12") above the page pill, the toast above the Recordings pill;
  - `webkit-portrait-r2-rot-320-player-taphint-toast-light`: 3 s after 744 → 320 with the player and its tap hint: the
    toast, the tap hint, the player and the page pill stacked with clear gaps.
- **The fixer's, in `.shots/b8-uifix-r2/`:** `webkit-slim-not-saving-warning-light`, `webkit-slim-toast-with-player-light`,
  `webkit-landscape-dock-bottom-toast-light` and `webkit-portrait-m6-reload-banner-light` (the reload banner with no
  Recordings pill). They match my probe numbers.
- **Library and B11v toasts at 320:** not re-shot. Round 2 changes only the `.toast` bottom offset, and the variable is
  unset once the editor unmounts (probe H1; Settings over the editor is the exception, Rt7), so re-check 1's sizes
  stand ("Restored to Work" 172×44; "Imported 1 notebook." with Open 275.8×58, Open 70×44; both 76 pt from the bottom).

### Ready-to-paste KNOWN_ISSUES lines (findings below major)

```
- B8 (Rt1): RM1's required @layout checks are partial: no E2E checks a toast against the recording pill/Pause/Stop or the mic-blocked, mic-in-use, reload and quota banners; the S13 and player checks run only if a toast shows (`e2e/b8-audio.spec.ts:680`, `:703`); no check asserts the 8 pt gap; removing the reset on unmount (`AudioEditorOverlay.tsx:148`) leaves every B8 test green.
- B8 (Rt2): the Recordings-pill-hides-under-banners rule (RM2) is E2E-checked for the S13 banner only (`e2e/b8-audio.spec.ts:678`); the `hasBanner` derivation in `src/app/editor/audio/fills.tsx:60` is untested.
- B8 (Rt3): the effective-dock fix (Rm1, `src/app/editor/audio/fills.tsx:87-89`) has no test; the bottom-dock E2E runs only at >= 1024 pt.
- B8 (Rt4): the Rm2 unit test covers `restoreFocusAfterAudioBanner` in `ResumeRecordingBanner.tsx:21-27`, which the app never runs; the app path (`fills.tsx:36-41`, `:157-162`) is only checked as "focus is not BODY" (`e2e/b8-audio.spec.ts:509`, `:533`).
- B8 (Rt5): two copies of the after-banner focus helper (`ResumeRecordingBanner.tsx:21-27`, `src/app/editor/audio/fills.tsx:36-41`).
- B8 (Rt6): the bottom-docked toolbar's top is a constant (`BOTTOM_DOCK_TOOLBAR_TOP_PX = 76`, `src/app/editor/audio/fills.tsx:34`), not measured like the banner and the overlay.
- B8 (Rt7): Settings opened over the editor (e.g. from the sync popover) keeps `--nen-editor-bottom-clearance`, because the editor stays mounted behind Settings; toasts there sit higher than usual by the editor's clearance (52 pt with the Recordings pill, 66–118 with the player, up to 226 at 320).
- B8 (Rn5): a start failure right after Stop is shown only after the 8 s Saved toast (`constants.ts:22`; FIFO queue `src/app/status/toasts.ts:50-109`).
- B8 (Rn6): `formatSpokenDuration` (`src/features/audio/constants.ts:384`) and the "of" in the scrubber's aria-valuetext (`AudioPlayerBar.tsx:300`) are hard-coded English.
- B8: the iPadOS/Safari microphone paths in the How to fix sheet are unverified on a device.
- B8 (n8, deferred): every B8 banner (resume, reload, microphone in use, microphone blocked, storage full) covers the page pill.
```

## Re-check 3 (2026-12-09, claude-opus-5-5)

VERDICT: PASS

**Counts (new findings in this re-check):** 0 blocker · 0 major · 0 minor · 4 nit.
- **Product:** every round 3 item is fixed, and nothing from earlier rounds has come back. In the editor, toasts sit at
  least 8 pt above the recording pill, Pause, Stop, the player, the Recordings pill, every B8 banner and a toolbar
  docked at the bottom. In the Library, and now also in Settings opened over the editor, they sit at the usual 76 pt.
  The docked toolbar's height is now measured instead of assumed. The Recordings pill steps aside for every banner.
- **Why PASS:** each ruled item now has a test, and each test fails when its fix is taken out. In re-check 2,
  removing the reset on unmount left every test green; now it fails B8g. The four nits are small: how the docked toolbar
  is found, a dimmed pill behind the Settings sheet, two tests that could flake on a slow machine, and one older weak
  focus check.

- **What:** re-check 3 of B8 UI fix round 3 by gemini-4-neon. I checked it against re-check 2's findings (Rt1 to Rt7)
  and the coordinator's rulings for round 3 (Rt1 to Rt7, ruling 2 on polling and settling, ruling 8 "each new or changed
  test fails on `cfb97ff`", ruling 9 on the KNOWN_ISSUES lines).
- **Checker:** Antigravity, Claude Opus 5.5 (a different model family from the author), task `task_2e8a57800523`.
- **Code checked:** `b0e0a14` on `Kav-1n/b8-uifix`. That is one code commit (`dd2623e`) and the note commit `b0e0a14` on
  top of `cfb97ff`: 9 files (+998/−160), one of them new (`src/app/editor/audio/fills.test.tsx`).
- **Report only:** no product or test code changed.
  - The throwaway probe specs `e2e/zz-b8-recheck3.spec.ts` and `e2e/zz-b8-recheck3b.spec.ts` were deleted before this
    commit.
  - Every temporary revert and mutation was restored, and `dist-e2e` was rebuilt clean afterwards (02:15 UTC).
    `git status` showed nothing but this note.
  - Screenshots, probe JSON and logs, and the E2E mutation log (`e2e-mut.status`) are in `.shots/b8-recheck3/`, which
    git ignores.

### Summary for Kavin

Round 3 was mostly tests, and they are now in place.
- **Toasts stay clear of everything at the bottom of a notebook.** New automated checks measure the gap between a toast
  and the recording pill, Pause, Stop, the player, the Recordings pill, every audio banner and a toolbar docked at the
  bottom, at the widths you asked for (320 to 1180 pt). Each check needs a gap of at least 7.5 pt. If the toast is
  missing, the check fails instead of quietly passing.
- **Leaving the notebook puts toasts back in their usual place**, 76 pt from the bottom. That now holds in the Library
  and in Settings opened from inside a notebook, and a test checks both.
- **The Recordings pill steps aside for every audio banner**, and a test checks each banner.
- **Focus lands on the right button** after you dismiss an audio banner: Record audio on wide screens, the Recordings
  pill or the page on narrow ones. The tests now check the exact button.
- **The bottom toolbar is measured** instead of assumed to be 52 pt tall, so a taller toolbar still keeps toasts clear.

I tried to break each fix, for example by deleting the line that resets the toast position, and every time a test
failed. The audio tests still take under a minute in Chromium.

Four small notes, none urgent:
- The toast code finds the bottom toolbar by its English name ("Writing tools").
- If "Storage is full" is showing and you open Settings from the notebook, the dimmed recording pill behind Settings
  slides down onto the dimmed banner. Neither can be tapped while Settings is open, and both go back in place when
  Settings closes.
- Two of the new tests check one toast at several screen sizes in a row. On a slow machine the toast could time out
  first and fail the test.
- One older test checks only that focus is somewhere after you close the player, not where.

### Item-by-item

"Failure confirmed" means I changed one line, or took the round 3 product change out of the working tree (the file as
at `cfb97ff`), then ran the named test, saw it fail for the right reason, and restored the file. Unit test line numbers
are in `src/app/editor/audio/fills.test.tsx` unless named otherwise. E2E line numbers are in `e2e/b8-audio.spec.ts`:
B8e, B8f and B8g are the tests at `:463`, `:602` and `:760`; B8g (`:760-1059`) is new in round 3. "Probe A" is my
throwaway spec on `chromium-landscape` and `webkit-portrait`. It measured the toolbar docked at the bottom at 744×1133,
820×1180, 1024×768, 1024×1366, 1180×820 and 1366×1024; a recording at 744 and 1366; the quota banner with Settings at
1180×820 and 820×1180; and a toast in Settings at 320, 820 and 1180 and in the Library. "Probe B" measured a toast
against the global recording pill in the Library and in Settings at 1180×820, 820×1180 and 320×800. On both probes
the two engines agree to within 1 pt.

| Item | Fixed? | Test | Failure confirmed? | Runtime evidence |
|---|---|---|---|---|
| Rt1 RM1's `@layout` checks; the reset on unmount guarded | Yes | E2E B8f, now unconditional: S13 banner `:689`, Recordings pill `:697`, scrubber and Play/Pause `:701-702`, toolbar docked at the bottom `:717` (≥ 1024). B8g: recording pill, Pause and Stop at 320/507/820/1024/1180 (`:791-800`); scrubber and Play/Pause at 320/507/820/1180 (`:807-822`); docked toolbar at 1180 (`:858-865`); the mic-blocked, mic-in-use, quota, S13 and reload banners at 320/507/820/1180 (sections 4 to 8, `:868-1036`; for quota, the pill ≥ 7.5 pt above the banner and the toast above the pill, `:948-967`); Settings and Library toasts 76 ± 1 pt from the bottom (`:1045`, `:1058`). `expectToastAbove` (`e2e/support/audio.ts:439-463`) polls for 4 s, needs a gap ≥ 7.5 pt and fails when there is no toast | Yes. Reset on unmount removed (`AudioEditorOverlay.tsx:148`): B8g fails at `:1058` (Received 52), where re-check 2 had every test green. Clearance never published (`bottomClearance.ts:53`): B8f fails at `:689` (Received −6) and B8g at `:797`; unit `:214` fails ("expected '' to be '8px'") | B8 passes on `chromium-landscape`, `webkit-slim` and `webkit-portrait`. Probe A: with the toolbar docked at the bottom, clearance 8 px at all 6 sizes on both engines (toast 84 pt from the bottom, 8 pt above the toolbar, measured at 1180). Recording at 744 and 1366: clearance 60 px, gaps 8 (pill), 12 (Pause) and 12 (Stop) |
| Rt2 RM2 checked per banner | Yes | E2E B8g: the Recordings pill has count 0 while each banner shows and is visible again after Dismiss: mic blocked `:884`/`:892`, mic in use `:918`/`:926`, S13 `:983`/`:991`, reload `:1003`/`:1036`. Unit `:99`: `hasBanner` for `interruptedFor`, `startErrorFor` and `savingWarningFor` | Yes. Each source dropped from `hasBanner` (`fills.tsx:70-72`) in turn: `:99` fails each time ("expected `<button…>` to be null"). `startErrorFor` dropped: B8g fails at `:884` (count 1) | Quota is moot, as in re-check 2: the Recordings pill never shows while recording, and the banner clears at Stop once writes recover |
| Rt3 Rm1 effective dock | Yes | Unit `:214` (dock clamped to top at compact and medium widths, kept at regular); E2E B8g section 3 (`:826-855`) at 320 and 507 with the dock set to bottom | Yes. `effectiveDock` → `toolbarPrefs.dock` (`fills.tsx:95-96`): `:214` fails ("expected '8px' to be ''"), and B8g fails at `:852` (320) | B8g section 3 passes on all three projects: the toolbar stays on top, the recording pill stays in the bottom corner, no overlap |
| Rt4 Rm2 focus on the app path | Yes | E2E `toBeFocused()`: Record audio at ≥ 744, or `main[tabindex]` below 744 with no recordings (B8e `:505-511`, `:528-533`); the Recordings pill at 320 (B8g `:893`); Record audio at 820 (B8g `:927`). Unit `:348` checks all three targets in order on `ResumeBannerFill` | Yes. `restoreFocusAfterBanner` made a no-op (`fills.tsx:48`): `:348` fails ("expected `<body>` to be `<button>`"); B8e fails at `:508` and B8g at `:893` | B8e and B8g pass on all three projects; `webkit-slim` (320) runs the narrow branch |
| Rt5 one focus helper | Yes | n/a (the copy's unit test went with it) | n/a | Only `restoreFocusAfterBanner` (`fills.tsx:43-49`) is left. The copy removed from `ResumeRecordingBanner.tsx` never ran in the app (re-check 2), so nothing changes for users |
| Rt6 docked toolbar measured | Yes (the ruling did not require a change) | No direct test; the dock checks (B8f `:717`, B8g `:858-865`) cover the result | n/a | Probe A: the measured top equals the old constant (76 pt) at all 6 sizes on both engines. Toolbar made 70 px tall: clearance 26 px, toast still 8 pt above it. Back to normal: 8 px. Toolbar hidden: the 76 pt fallback. Dock moved to top: no clearance. See Ru1 |
| Rt7 clearance only while the editor is the active route | Yes | Unit `:214` (the clearance goes while the base outlet is inert); E2E B8g section 9 (`:1038-1045`) | Yes. `setEditorRouteActive` forced true (`fills.tsx:105`, as at `cfb97ff`): `:214` fails ("expected '8px' to be ''"), and B8g fails at `:1045` (Received 52) | Probe A: the Settings toast sits 76 pt from the bottom at 320 (stack), 820 and 1180 (sheet), on both engines. After Settings closes, the editor's toast is back at 140 pt (320) or 128 pt, 8 pt above the Recordings pill. Side effect: Ru2 |
| Ruling 2: poll after each resize; toolbar settled first | Yes, with one soft spot (Ru3) | Each of the 14 `setViewportSize` calls in B8g is followed by `expect.poll` or an auto-waiting locator check. `startToolbarRecording` (`e2e/support/audio.ts:398-410`) waits up to 5 s for Record audio at ≥ 744 | n/a | No flake in my runs or the fixer's (18 of 18 on three WebKit projects). Below 744 the helper waits for "More options", which the wide layout also shows (Ru3) |
| Ruling 8: each new or changed test fails on `cfb97ff` | Yes | All of the above | Yes. With `fills.tsx` as at `cfb97ff`, unit `:214` fails. With all 4 product files as at `cfb97ff` and the round 3 tests kept, B8g fails at `:1045`; the other 6 E2E tests pass. Both failures are Rt7. That is expected: Rt1 to Rt4 were missing tests for code that was already right, so each test was shown to fail under a one-line change instead (rows above) | n/a |
| Ruling 9: KNOWN_ISSUES lines | Accurate | n/a | n/a | The fixer's four lines (`B8-uifix.md:229-232`) match the code: Rn5 (`constants.ts:22`; FIFO queue `src/app/status/toasts.ts:50-109`), Rn6 (`constants.ts:384`; `AudioPlayerBar.tsx:300`, `:505`), n8 (deferred), and the iPadOS 26 microphone paths (unverified) |
| Test cost (at most about +3 min) | Met, per project | n/a | n/a | `b8-audio.spec.ts` on `chromium-landscape`: 7 passed in 56.7 s (round 2: 1.0–1.3 min), of which B8g takes 28.3 s. `webkit-portrait`: 7 passed in 2.7 min; `webkit-slim`: 4 in 1.6 min; B8g takes 1.0 min on each. Across the 7 projects whose filters include `@layout` tests, B8g's own time adds up to about 6.5 min, roughly 3.2 min of wall-clock at 2 workers (estimate from runs on this server under load, WebKit under `nice`) |
| Rn1–Rn4, Rn7, Rn8 | Still fixed | As in re-check 2 (`audioUi.test.tsx`, `service.test.ts`; Rn2 E2E now `:459`) | Not re-run | `AudioPlayerBar.tsx`, `AudioEditorOverlay.tsx` and `serviceRuntime.ts` are untouched in round 3, and their tests pass (66 of 66 unit tests; B8 E2E on three projects) |
| R1–R5 | Met | As in re-check 2 | Not re-run | R5's "never overlaps toasts or banners" is now guarded by the Rt1 and Rt2 checks |
| Exception 1 ToastPill | Met | E2E `:1045`, `:1058` (76 ± 1 pt) | n/a | `ToastPill.tsx` and `Overlays.module.css` are untouched in round 3. The Library and Settings now keep the default toast offset (Rt7) |
| Exception 2 Dialog props | Met | `src/ui/overlays/overlays.test.tsx:318` | n/a | `Dialog.tsx` is untouched; the test passes |
| Scope | Met | n/a | n/a | All 9 files are B8 files: `src/features/audio/**`, `src/app/editor/audio/**`, `e2e/b8-audio.spec.ts`, `e2e/support/audio.ts` and the fixer's note |

### New findings

Same severity scale as above. Overlaps are in px² of CSS pixels; "gap" is the element's top minus the toast's bottom.
No blocker, major or minor findings.

#### Nits

- **Ru1. The docked toolbar is found by its English label, and only once.**
  - `findToolbar()` (`fills.tsx:125-127`) looks for `[role="toolbar"][aria-label="Writing tools"]`. That is the English
    string `editor.toolsLabel` (`src/ui/strings/editor.ts:9`; only English exists today).
  - If the label does not match, it takes the first `[role="toolbar"]` on the page. That could be the selection bar
    (`SelectionActionBar.tsx:360`), the format bar (`FormatBar.tsx:169`) or the crop overlay (`CropOverlay.tsx:446`).
  - The `ResizeObserver` watches the element found when the effect ran. A re-mounted toolbar, or one that moves without
    changing size, is picked up only at the next window resize.
  - Today the measured value equals the old constant at every size, and growing, hiding and re-docking all work
    (probe A).
  - Fix: find the toolbar by a data attribute or a ref on `ToolbarCapsule.tsx:434`.
- **Ru2. Settings over the editor also drops the banner variable.**
  - While the editor is inert, `applyClearance` (`bottomClearance.ts:35-38`) removes `--nen-audio-banner-top` as well
    as `--nen-editor-bottom-clearance`.
  - With the quota banner up and Settings open as a sheet (1180×820 and 820×1180), the editor's recording pill, dimmed
    behind the scrim, drops back onto the dimmed banner. Overlap 1720 px² (gap −6 pt) in Chromium and 2007 px² (−7) in
    WebKit (`chromium-landscape-r3-1180-quota-settings-light`, `webkit-portrait-r3-820-quota-settings-light`).
  - Nothing behind the scrim can be tapped while Settings is open, and the pill goes back above the banner when
    Settings closes.
  - Fix: remove only `--nen-editor-bottom-clearance` while the route is inactive.
- **Ru3. Two B8g sections ride one 8 s toast across several resizes.**
  - Section 1 (`:791-800`) checks the Saved toast seeded at `:784-789` at five widths. Section 2 (`:807-822`) checks one
    "Nothing was recorded" toast at four. Both toasts last 8 s (`SAVED_TOAST_DURATION_MS`, `constants.ts:22`).
  - I replayed both loops. Chromium finished them 0.9–2.3 s after the toast appeared. WebKit, under `nice` on this
    server at load average 50–70, took 2.7–5.2 s. So a slower runner could outlast the toast.
  - A missing toast fails the check rather than passing it, so the risk is a flaky test, not a hole in the test.
  - Below 744, `startToolbarRecording` (`e2e/support/audio.ts:406-409`) waits for "More options", which the wide
    layout also shows. Right after a resize to 320 (`:830`), it could open the wide layout's menu before the toolbar
    re-lays out. I did not see this in any run.
  - Fix: raise a fresh toast at each width, and wait for a narrow-layout signal before opening More.
- **Ru4. R10 still checks only "not BODY" after the player closes.** `e2e/b8-audio.spec.ts:445-451` (from `72eb56d`,
  round 1) closes a player opened from the Saved toast's Play and asserts only that focus is not on `<body>`. Rt4
  replaced the same weak check in B8e, but this one was outside its scope. Fix: `toBeFocused()` on the intended
  element, as Rn2 does at `:459`.

#### Checked and not a finding

- **A toast next to the global recording pill (probe B).** When you leave the editor while recording, a global
  recording pill shows at the bottom right. It also shows in Settings over the editor, because that counts as no open
  notebook (`src/app/audio/GlobalRecordingPillFill.tsx:20-23`).
  - With a toast up, at 1180×820, 820×1180 and 320×800, in the Library and in Settings, on both engines: the toast's
    bottom is 76 pt from the bottom and the pill spans 24–72 pt (48 tall). That is a 4 pt gap and no overlap.
  - Horizontal overlap is 0 at 1180, 119–120 at 820, and 280 at 320, where both are full width.
  - This follows from the CSS: the toast's bottom is 24 + 44 + 8 = 76 (`Overlays.module.css:382-385`), the pill is
    anchored 24 pt from the bottom (`Audio.module.css:48-55`), and the compact pill is 48 tall (`:115`).
  - Library toasts at 76 pt are what the ruling asked for, and the Library has looked like this since B8. There, the
    pill's Pause and Stop hit-test as themselves (`chromium-landscape-r3b-library-320-global-toast-light`).
  - WebKit's Library step at 320 found no toast: it had expired, 10.0 s after it appeared. Chromium measured that
    step.
- **The global pill behind Settings.** The Settings sheet layer covers the whole viewport with the scrim at z 60
  (`src/app/App.module.css:26-35`), above the global pill (z 40). At 320 the Settings stack is opaque (`:38-44`). So the
  pill's Pause and Stop hit-test as the Settings layer (a DIV) or the stack (a NAV). That is normal modal behaviour and
  not new in round 3. Settings has two `nen-recording-pill` elements: the inert editor's and the global one.
- **The Settings toast over the dimmed editor pill.** At 820 the Settings toast, now at 76 pt, covers part of the
  editor's dimmed recording pill behind the scrim (`chromium-landscape-r3b-settings-820-global-toast-light`). The ruling
  asked for 76 pt, and the editor is inert there.
- **Quota and RM2:** moot, as in re-check 2. I did not test Stop while writes still fail.
- **n8 (deferred, still open):** every B8 banner still covers the page pill.
- **Train 9.** At 02:27 UTC `Kav1n/train-9-stage` was at `35932da`, and
  `git merge-tree --write-tree Kav1n/train-9-stage b0e0a14` was clean (tree `d9ffd14`). Round 3 touches nothing under
  `src/ui/strings`, so there is no new TS2590 risk.
- **Bundle:** the editor chunk grew by 0.3 KB gz (186.5 to 186.8 KB, limit 250).

### The clearance mechanism after round 3 (probes A and B)

- **Docked toolbar (Rt6).** At all 6 sizes on both engines, the live measurement found a 52 pt toolbar with its top
  76 pt from the bottom. So the clearance stayed 8 px, and the toast sat 84 pt from the bottom, 8 pt above the toolbar
  (measured at 1180).
  - Toolbar grown to 70 px: clearance 26 px, toast 102 pt from the bottom, gap 8. Back to normal: 8 px.
  - Toolbar hidden: the 76 pt fallback, 8 px. Shown again: 8 px.
  - Dock moved to top: no variable, toast at 76. Back to bottom: 8 px.
  - Library: no variable, toast at 76. Back in the editor: 8 px.
- **Recording at 744 and 1366** (dock at the top): clearance 60 px, toast 136 pt from the bottom, gaps 8 (pill), 12
  (Pause) and 12 (Stop), on both engines.
- **Settings over the editor (Rt7).** The editor stays mounted behind Settings, and its outlet gets `inert` and
  `aria-hidden` (`src/app/App.tsx:221-228`). A `MutationObserver` on that outlet (`fills.tsx:98-117`) turns the
  clearance off and on again, and its cleanup sets the route back to active.
  - With a toast up, the toast sits 76 pt from the bottom in Settings at 320 (stack), 820 and 1180 (sheet), on both
    engines. In the editor it sits at 140 pt (320) or 128 pt. After Settings closes, it is back at 140 or 128, 8 pt above
    the Recordings pill.
- **Quota banner and Settings.** In the editor at 1180: clearance 74 px and banner top 82 (WebKit: 75 and 83), with the
  pill 8 pt above the banner.
  - Settings open: both variables are removed and the dimmed pill drops onto the dimmed banner (Ru2).
  - Settings closed: both are restored.
  - After Stop the banner was gone, the clearance was 52 px, and the toast sat 8 pt above the Recordings pill.
- **Global pill (probe B):** see "Checked and not a finding".

### Checks run (all on `b0e0a14`, port 5890, `. scripts/env.sh` first)

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 (52 s) |
| `npm run lint` | exit 0, 0 warnings (173 s) |
| `npx vitest run --maxWorkers=2 src/features/audio src/app/editor/audio src/ui/strings` | 8 files, 42 tests passed |
| `npx vitest run --maxWorkers=2 src/ui/overlays src/ui/status src/app/audio` | 4 files, 24 tests passed (12 files and 66 tests in all, as the fixer reported) |
| `npm run build` | exit 0 |
| `npm run check:bundle` | PASS. Initial JS 189.6 KB gz (≤ 200), editor chunk 186.8 KB (≤ 250; re-check 2: 186.5). Precache 6.15 MB, 317 files |
| `npm run check:dist` | passed (321 files, CSP OK) |
| `npm run build:e2e` | exit 0 (and again, clean, after the mutations) |
| `e2e/b8-audio.spec.ts`, `chromium-landscape` | 7 passed (56.7 s): S14 6.8 s, AUD-1 12.8 s, AUD-2 11.7 s, B8e 7.5 s, R10 13.8 s, B8f 20.5 s, B8g 28.3 s |
| `e2e/b8-audio.spec.ts`, `webkit-portrait`, with screenshots | 7 passed (2.7 min); B8g 1.0 min |
| `e2e/b8-audio.spec.ts`, `webkit-slim` (the 4 `@layout` tests), with screenshots | 4 passed (1.6 min); B8g 1.0 min |
| `e2e/u1-geometry.spec.ts`, `chromium-landscape` | 5 passed (19.1 s) |
| Probe A, `chromium-landscape` and `webkit-portrait` (dock, recording, quota with Settings, toasts in Settings and the Library, timing of B8g sections 1 and 2) | passed on both (45 s; 2.3 min) |
| Probe B, `chromium-landscape` and `webkit-portrait` (toast and the global pill in the Library and Settings) | passed on both (32.5 s; 2.7 min) |
| `git merge-tree --write-tree Kav1n/train-9-stage b0e0a14` | clean, tree `d9ffd14` (train 9 at `35932da`, 02:27 UTC) |

- **Run settings:** one spec per command, one Playwright run at a time on port 5890 (behind a lock file),
  `--workers=2` (probe B 1), WebKit under `nice -n 10`, `--retries=0`. No full CI and no repeat loop: no run flaked, and
  the fixer's three WebKit projects passed 18 of 18. Load average was 50–70 throughout.

**Taking each fix out (each file restored afterwards; E2E on `chromium-landscape` against a rebuilt `dist-e2e`):**

| Change | Result |
|---|---|
| `fills.tsx` as at `cfb97ff` | unit `:214` fails ("expected '8px' to be ''") |
| `hasBanner` without `interruptedFor`, `startErrorFor` or `savingWarningFor`, each in turn (`fills.tsx:70-72`) | unit `:99` fails each time ("expected `<button…>` to be null") |
| `startErrorFor` dropped from `hasBanner`, E2E | 1 failed: B8g `:884` (Recordings pill count 1, expected 0) |
| `effectiveDock` → `toolbarPrefs.dock` (`fills.tsx:95-96`) | unit `:214` fails ("expected '8px' to be ''"); E2E 1 failed: B8g `:852` (toolbar and pill at 320) |
| `restoreFocusAfterBanner` made a no-op (`fills.tsx:48`) | unit `:348` fails ("expected `<body>` to be `<button>`"); E2E 2 failed: B8e `:508`, B8g `:893` |
| `setEditorRouteActive` forced true (`fills.tsx:105`) | unit `:214` fails ("expected '8px' to be ''"); E2E 1 failed: B8g `:1045` (Received 52) |
| Clearance never published (`bottomClearance.ts:53`) | unit `:214` fails ("expected '' to be '8px'"); E2E 2 failed: B8f `:689` (S13 banner, Received −6), B8g `:797` |
| No reset on unmount (`AudioEditorOverlay.tsx:148`), E2E | 1 failed: B8g `:1058` (Received 52). Re-check 2: every test passed |
| The 4 product files as at `cfb97ff`, round 3 tests kept, E2E | 1 failed, 6 passed: B8g `:1045` (Received 52), as expected (ruling 8 row) |

### Screenshots inspected

- **Mine, in `.shots/b8-recheck3/`:** 82 PNGs (probe A and B shots, plus the B8 spec's own shots from my
  `webkit-portrait` and `webkit-slim` runs) and the probe JSON and logs. I read all the probe output and looked at these
  PNGs:
  - `chromium-landscape-r3-dock-bottom-grown-1180-light`: the toast 8 pt above the bottom toolbar grown to 70 px;
  - `chromium-landscape-r3-1180-quota-settings-light`: the dimmed editor pill slightly over the dimmed quota banner
    (Ru2). The sheet covers most of the global pill; only its Pause and Stop show at the right;
  - `webkit-portrait-r3-820-quota-settings-light`: the same at 820. The dimmed editor pill sits at the bottom left,
    slightly over the banner. The global pill ("00:26 Geometry notes Not saving") sits at the bottom right, below the
    sheet;
  - `chromium-landscape-r3-320-settings-toast-light`: full-screen Settings at 320, the toast "Nothing was recorded.
    Check the microphone and try again." at 76 pt;
  - `chromium-landscape-r3-1180-settings-toast-dark`: the Settings sheet with the toast at 76 pt, centred, clear of
    the dimmed Recordings pill at the bottom left;
  - `chromium-landscape-r3b-settings-820-global-toast-light`: the Settings toast over the right part of the dimmed
    editor recording pill, with the dimmed global pill 4 pt below the toast;
  - `chromium-landscape-r3b-library-320-global-toast-light`: Library at 320, the toast 4 pt above the global pill, both
    full width. Tight, but no overlap;
  - `webkit-slim-not-saving-warning-light`: at 320, the "Storage is full" banner with Dismiss at the bottom and the
    recording pill ("00:01 Not saving", Pause, Stop) above it with a clear gap;
  - `webkit-portrait-toast-with-player-light`: at 820, the "Saved Recording 1 · 00:09 Play" toast above the tap hint
    and the player, with the page pill below.
- **The fixer's round 3 shots:** none. The round 3 section of `B8-uifix.md` lists none and `.shots/` has no round 3
  folder; my `webkit-portrait` and `webkit-slim` runs re-made the B8 spec's shots.

### Ready-to-paste KNOWN_ISSUES lines (findings below major)

Re-check 2's Rt1 to Rt7 lines are closed by round 3; do not add them. The last four lines are the fixer's
(`B8-uifix.md:229-232`), checked above.

```
- B8 (Ru1): the bottom-docked toolbar is found by its English aria-label "Writing tools", else the first [role="toolbar"] on the page (`src/app/editor/audio/fills.tsx:125-127`), and its ResizeObserver keeps the element found when the effect ran; a data attribute or ref on the toolbar would be sturdier.
- B8 (Ru2): with Settings open as a sheet over an editor that shows the storage-full banner, `applyClearance` also removes `--nen-audio-banner-top` (`src/features/audio/ui/bottomClearance.ts:35-38`), so the inert, dimmed recording pill drops onto the dimmed banner behind the scrim until Settings closes.
- B8 (Ru3): B8g reuses one 8 s toast across 5 widths (`e2e/b8-audio.spec.ts:791-800`) and 4 widths (`:807-822`); WebKit used up to 5.2 s of it on a loaded server, so a slow runner may flake; below 744 pt `startToolbarRecording` waits for "More options", which the wide layout also shows (`e2e/support/audio.ts:406-409`).
- B8 (Ru4): R10 asserts only that focus is not BODY after closing a player opened from the toast's Play (`e2e/b8-audio.spec.ts:445-451`).
- B8 (Rn5): a start failure right after Stop waits behind the 8 s Saved toast (src/features/audio/constants.ts:22) in the shared FIFO toast queue (src/app/status/toasts.ts:50-109).
- B8 (Rn6): formatSpokenDuration (src/features/audio/constants.ts:384) and the "of" in the scrubber's aria-valuetext (src/features/audio/ui/AudioPlayerBar.tsx:300, :505) are hard-coded English.
- B8 (n8, deferred): every B8 banner in editor.banner covers the bottom-start page pill while active.
- B8 (unverified): iPadOS 26 Safari and Home Screen PWA microphone-permission paths in the "How to fix" sheet have not been verified on physical iPadOS 26 hardware.
```
