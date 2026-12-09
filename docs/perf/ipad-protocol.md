# iPad performance protocol (Q1 → H1)

Written by Q1 on 2026-12-09 for Kavin and task H1. Server figures: `docs/perf/bench-baseline.json` (`npm run bench`).

## Executive summary

- The server bench runs headless Chromium on a shared Linux machine with no GPU and no Apple Pencil. It catches
  regressions; it cannot judge tip-to-ink lag, ProMotion cadence, GPU frame rate, memory kills (Jetsam) or battery.
  **The iPad decides those**, with this checklist.
- Five owner steps (Q1 spec): **(1)** 240 fps tip-to-ink video, **(2)** 120 Hz against 60 Hz and WebKit Bug 284852,
  **(3)** a 500-page PDF fling with handwriting recognition running, **(4)** 30 minutes of audio and handwriting against
  handwriting alone (battery), **(5)** pasting a copied selection as a PNG. Optional quick checks cover the rest of the
  benchmark matrix's iPad column.
- Everything you need is in the app: the **Diagnostics HUD** (Settings or `?hud=1`), the **Stroke prediction** switch
  and **Export ink trace**. No Mac, Web Inspector or cable is needed.
- Time: about 30 minutes for steps 1, 2, 3 and 5, plus two 30-minute battery runs for step 4 (they can be on other
  days). Fill in the tables below and the summary at the end; H1 copies the results into its note.

## Before you start

### Equipment

| Item | Notes |
|---|---|
| iPad and Apple Pencil | A ProMotion (120 Hz) iPad for steps 1 to 5; a 60 Hz iPad as well for step 2 if one is available |
| iPhone that films 240 fps slow motion | Camera → Slo-Mo; pick the 240 fps format in Settings → Camera → Record Slo-mo **(unverified path)** |
| Phone stand or tripod, bright light | 240 fps needs a lot of light; film from above, nib and screen in focus |
| Printed or transparent ruler (mm) | Lies along the stroke path so the video shows speed |
| A PDF of 500 pages or more | Any long PDF, such as a public-domain book |
| Charger | Unplugged during step 4 |

Write down the iPad model, iPadOS version, Apple Pencil model and the build's commit (the one H1 serves) in the
summary table.

### Safari tab and Home Screen app

Several steps compare the same build in a **Safari tab** and as a **Home Screen web app** (Safari → Share → Add to
Home Screen). The Home Screen app has no address bar, so use the Settings switches there instead of URL flags.

### Turning the HUD on

| Way | How | Lasts |
|---|---|---|
| Settings switch | Settings → **Gestures** → **Advanced** → **Diagnostics HUD** | Until switched off (device setting) |
| URL flag (Safari tab) | Add `?hud=1` to the app's address, for example `https://<host>/?hud=1&predict=0#/n/<notebook id>` | This session; never saved |
| Hardware keyboard | ⌥⇧⌘D shows or hides the HUD | Showing turns the Diagnostics HUD switch on (until switched off); hiding turns it off and drops the URL flags for this session |

- While the HUD shows, whichever way it was turned on, two rows appear under the Diagnostics HUD switch: **Stroke
  prediction** (a switch) and **Export ink trace** (a button). With `?hud=1` the switch itself stays off, because the
  URL flag is never saved.
- `predict=0`, `predict=1` or `predict=2` sets how many predicted Pencil samples draw ahead of the nib (0 = off). It
  works only together with `hud=1` and is never saved.
- Which prediction applies while the HUD shows: the URL's `predict`, else the Stroke prediction switch (on = 2 samples,
  off = none), else the default (2 samples). With the HUD hidden, the default always applies. So `predict=1` is only
  possible in a Safari tab.
- The HUD panel sits in the top corner away from your writing hand and never takes touches.

### What the HUD shows

| Label | What it is | Flagged (red, semibold) when |
|---|---|---|
| Frame rate | Animation frames per second | — |
| Display cadence | 120 Hz or 60 Hz: 120 Hz when the median frame time over the last 120 frames is under 12.5 ms (named once 10 frames are in), so a 120 Hz screen reads 60 Hz while more than half its frames run long | — |
| Frame time p50 / p95 / max | Over the last 120 frames, ms | p95 over 20 ms |
| Frames over 20 ms | Count over the frames in that window | p95 over 20 ms |
| Pointer moves | Pen moves since the HUD opened | — |
| Coalesced per move | Pencil samples delivered per move (`getCoalescedEvents`) | — |
| Predicted per move | Predicted samples per move | — |
| Prediction | `on (samples/horizon ms)` or `off` | — |
| Move time p95 / max | App time per Pencil move, ms | p95 over 4 ms |
| Wet ink p95 | Time to draw the live stroke per move, ms | over 1.5 ms |
| Tile memory | Rendered tile memory against the 250 MB cap | over 250 MB |
| Open page docs | Page documents open, shown against 13 (one page on screen ± 6) | over 13, which is normal with more than one page on screen: the limit is visible pages + 12 (14 with two) |
| Pen | Pressure, altitude, azimuth, twist, tilt X and Y, contact size | — |
| Touch details | Each recent touch: type, claim (palm, pen, draw, scroll, gesture, ignored), size, duration; the last gesture | — |

## Step 0: export an ink trace (do this after each step)

While the HUD shows, the app keeps the **last 60 seconds** of Pencil and touch input in memory. It is never saved,
synced or uploaded, and switching the HUD off clears it. To keep a record of a run:

1. Open Settings over the editor (the trace is of the notebook that is open).
2. Settings → Gestures → Advanced → **Export ink trace**. The file is
   `notenoughnotes-YYYYMMDD-HHMMSS.nentrace.json` (local time). With no notebook open it is an empty trace.
3. Note where the file lands. In a Safari tab it should go to Downloads in the Files app; in the Home Screen app you
   may get a preview or share sheet, then Save to Files. **(Both unverified: record what happens.)**

The trace holds pen positions and timings, so it shows your handwriting's shape: share it only with H1, not publicly.

## Step 1: tip-to-ink lag on 240 fps video (`INK-2`, `P-WET`)

Target: **18 ms or less** from nib contact to the first ink pixel. One video frame is **4.17 ms**.

1. Open a blank page. Lay the ruler along a straight path of about 120 mm on the screen (a transparent ruler on the
   glass, or a printed one just beside the path) and set up the iPhone above, filming at 240 fps.
2. For each configuration in the table, draw 5 straight strokes along the ruler at about **200 mm/s** (100 mm in half a
   second). Put the nib down cleanly at the start of the ruler each time.
3. In the Photos app, step through each stroke frame by frame. Count the frames from **the first frame the nib touches
   the glass** to **the first frame with ink under it**. Lag = frames × 4.17 ms.
4. Optional, while the stroke moves: measure the gap in mm between the nib and the end of the ink in a mid-stroke frame;
   lag = gap ÷ speed (speed = mm travelled ÷ frames × 240).

| Configuration | How | Lag per stroke (frames) | Median ms | ≤ 18 ms? |
|---|---|---|---|---|
| Safari tab, prediction off | `?hud=1&predict=0` | | | |
| Safari tab, prediction on (2) | `?hud=1&predict=2` | | | |
| Home Screen app, prediction off | HUD on, Stroke prediction off | | | |
| Home Screen app, prediction on (2) | HUD on, Stroke prediction on | | | |

Also note anything the eye catches: a predicted tail overshooting at stroke ends, or a hook when the nib lands.

## Step 2: 120 Hz against 60 Hz, and WebKit Bug 284852 (`R4a`, `ARCHITECTURE.md` §13)

WebKit delivers one Pencil move per display frame, with the extra Pencil samples as coalesced events. ProMotion iPads
scan the Pencil at 240 Hz and 60 Hz iPads at 120 Hz (`docs/research/web-pencil-platform.md`), so Coalesced per move
should read about **2** at 120 Hz on a ProMotion iPad, about **4** on a ProMotion iPad running at 60 Hz and about **2**
on a 60 Hz iPad. [WebKit Bug 284852](https://bugs.webkit.org/show_bug.cgi?id=284852) can drop the coalesced (and
predicted) samples when a palm touches the screen alongside the Pencil; the app then falls back to the move events
alone, so strokes stay continuous but carry fewer samples. If the bug hits, Coalesced per move falls to about 1 with
the palm resting.

1. HUD on. Open a blank page.
2. Palm lifted: write continuous cursive for 10 seconds, then read Frame rate, Display cadence, Coalesced per move and
   Predicted per move.
3. Palm resting on the glass the whole time (Touch details should show a `palm` claim): write for 10 seconds and read
   the same figures.
4. Do both in a Safari tab and in the Home Screen app, and on a 60 Hz iPad if you have one. A ProMotion iPad can be
   held at 60 Hz with Settings → Accessibility → Motion → Limit Frame Rate, and Low Power Mode may do the same
   **(both unverified)**: the Display cadence row tells you what you got.
5. Prediction at each cadence: in a Safari tab, compare `?hud=1&predict=1` with `?hud=1&predict=2` by eye (or with the
   step 1 method). Record which looks better: too many samples overshoot at stroke ends, too few lag on fast strokes.

| Where | Palm | Frame rate | Display cadence | Coalesced per move | Predicted per move |
|---|---|---|---|---|---|
| Safari tab | lifted | | | | |
| Safari tab | resting | | | | |
| Home Screen app | lifted | | | | |
| Home Screen app | resting | | | | |
| 60 Hz (how: ………) | lifted | | | | |
| 60 Hz | resting | | | | |

Decision to record: should `predictionMaxSamples` be **1 at 120 Hz and 2 at 60 Hz** (today it is 2 everywhere, with a
16 ms horizon)? Answer: ……… Does the Home Screen app run at 120 Hz? ……… Did a resting palm cut the coalesced
samples? ………

## Step 3: 500-page PDF fling with recognition running (`PDF-1`, `SRCH-2`, `P-MEM`, `P-HWR`)

Targets: **Tile memory 250 MB or less**, Open page docs at most visible pages + 12 once the scroll stops (13 with one
page on screen, 14 with two; ADR-0002 §11), **0 tab reloads**, recognition **800 ms or less per line**.

1. Library → **New** → **Import PDF**, pick the 500-page PDF, and wait until the import finishes.
2. Settings → **Handwriting search** → **English handwriting model** → **Download** (about 68 MB of model and 15 MB
   of runtime; progress reads "Downloading English handwriting model · x of y MB").
3. Write a few lines of handwriting on 5 to 10 pages (of the PDF or of another notebook) so recognition has work; the
   status reads "Recognizing handwriting · x of y pages" while it runs.
4. HUD on. While recognition runs, fling-scroll the PDF from the first page to the last and back, three times.
5. Watch Tile memory and Open page docs; note the highest values, and Open page docs once the scroll has stopped with
   one page on screen. A tab reload or a "This webpage was reloaded" style message means iPadOS killed the page for
   memory **(wording unverified)**: count them.
6. Recognition time per line (coarse): write 10 lines on one fresh page, leave the page, and time with a stopwatch from
   "Recognizing handwriting" appearing to it disappearing; divide by 10.

| Run | Max Tile memory (MB) | Open page docs: max / stopped, one page on screen | Tab reloads | Blank tiles over 1 s? | Frames over 20 ms while flinging |
|---|---|---|---|---|---|
| Safari tab | | | | | |
| Home Screen app | | | | | |

Recognition: ……… s for 10 lines = ……… ms per line (target ≤ 800 ms).

## Step 4: 30 minutes of audio and handwriting against handwriting alone (`PRD.md` §11.2, `P-AUD`)

Target: audio recording (1-second chunks, `MediaRecorder.start(1000)`) costs **10 percentage points of battery or less**
over 30 minutes compared with handwriting alone.

Keep conditions the same for both runs: charger unplugged, start between 80 % and 90 %, fixed brightness (turn
Auto-Brightness off), the same Wi-Fi and Bluetooth state, other apps closed, the HUD off, the same room.

1. Run A: open a notebook, tap **Record audio** in the editor, and write continuously for 30 minutes; then tap **Stop
   recording**. Note the battery percentage before and after.
2. Run B (another time, same conditions): write continuously for 30 minutes without recording.
3. After run A, open the recording from **Recordings** and scrub back and forth through it with the HUD on: note Frame
   time p95 and any stutter while the strokes replay (the `P-AUD` scrub row the server could not measure).

| Run | Start % | End % | Drop |
|---|---|---|---|
| A: audio and handwriting | | | |
| B: handwriting alone | | | |
| A − B (target ≤ 10 points) | | | |

Replay scrub: Frame time p95 ……… ms, stutter: ………

## Step 5: copy a selection as a PNG (`KNOWN_ISSUES.md` B3s)

The app writes the copied selection to the clipboard as a PNG (`ClipboardItem`) inside the tap. Whether iPadOS keeps
that write as part of the user gesture is unverified.

1. Draw a few strokes, select them with the **Lasso**, tap **Copy** in the selection menu.
2. Switch to Apple Notes and paste; then to Freeform and paste.
3. Do it in a Safari tab and in the Home Screen app.

| Where | Pasted into Notes? | Pasted into Freeform? | Looks right? | App message, if any |
|---|---|---|---|---|
| Safari tab | | | | |
| Home Screen app | | | | |

## Optional quick checks (the matrix's other iPad items)

| Row | What to do | Target | Result |
|---|---|---|---|
| `P-MOVE` | HUD on, write fast cursive for 10 s | Move time p95 ≤ 4 ms; Wet ink p95 ≤ 1.5 ms | |
| `P-PAN` | HUD on, pan and pinch a dense page (thousands of strokes, or heavy pencil shading) | Frame rate ≥ 55; Frame time p95 ≤ 20 ms; few Frames over 20 ms; tiles sharp again within 250 ms of lifting the fingers | |
| `P-OPEN` | Open a 100-page notebook from the Library (opened once before), filmed at 240 fps | First page's ink ≤ 500 ms after the tap | |
| `P-COLD` | Airplane mode; close the Home Screen app fully; launch it, filmed | Library ≤ 1.5 s; nothing jumps on the splash | |
| `P-PDF` | Import a 100-page PDF; export 20 annotated pages (editor → Share & export) | First page ≤ 2 s; export ≤ 8 s | |
| `P-XFORM` | Lasso about 1,000 strokes, drag and drop them | No visible hitch on drop; Frames over 20 ms stays low | |
| `P-COMMIT` | Draw a stroke and reload the tab (or close the app) right after lifting | The stroke is there after the reload | |
| `P-SRCH` | Type in the Library search with a large library | Results keep up with typing (≤ 150 ms per key) | |

## Results summary

| Field | Value |
|---|---|
| Date, tester | |
| iPad model, iPadOS, Safari version | |
| Apple Pencil model | |
| Build commit | |
| Step 1: median tip-to-ink, tab off / tab on / app off / app on (ms) | |
| Step 2: cadence tab / app; coalesced per move palm lifted / resting; prediction decision | |
| Step 3: max Tile memory; max Open page docs; tab reloads; ms per recognized line | |
| Step 4: battery A − B (points); replay scrub p95 | |
| Step 5: PNG paste works in tab / app | |
| Quick checks failed | |
| Trace files kept (names) | |

## How the server figures relate

The bench's `P-WET` (wet ink drawn in the same task as the move), `P-MOVE`, `P-PAN`, `P-OPEN`, `P-COLD`, `P-PDF`,
`P-MEM` and `P-HWR` browser rows run on the server's headless Chromium (`perf-chromium`), with the machine's load average
recorded beside each figure. They are baselines for spotting regressions between builds, not verdicts: `P-PAN` frame
rates in particular depend on software compositing and on how busy the server is (see `docs/notes/Q1.md`). Where this
checklist and the server disagree, this checklist wins.
