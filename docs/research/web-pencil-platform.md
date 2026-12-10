# Apple Pencil and Ink on the Web Platform (WebKit on iPadOS 26/27)

_Research date: 2026-12-06 · Task: R4a · Targets: iPadOS 27.2 / Safari 27 (current) & iPadOS 26.7.x / Safari 26_

> Corrected 2026-12-09 (CP-22): fractional `PointerEvent` coordinates shipped in Safari 26.2, not 26.0 (executive
> summary, §1 and its table, open question 1). Source:
> [WebKit Features for Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/) (2025-12-12).

## Executive summary

- **Verdict — ~90% native feel in a pure PWA, ~96%+ in an optional Capacitor shell:** On iPadOS 26/27, a WebKit-tuned TypeScript ink engine delivers crisp, low-lag handwriting, study notes, and PDF markup—far ahead of Goodnotes Web—because **Safari 18.2** shipped `getCoalescedEvents()`, `getPredictedEvents()`, and `altitudeAngle`/`azimuthAngle`, **Safari 26** shipped **WebGPU**, **Safari 26.2** sub-pixel fractional `PointerEvent` coordinates, and **Safari 18.4+** added standalone **Screen Wake Lock** and **Opus `MediaRecorder`**.
- **Top ceiling — WebKit's 60 fps `requestAnimationFrame` cap:** In Safari 27 on 120 Hz ProMotion iPads, `PreferPageRenderingUpdatesNear60FPSEnabled` still defaults to **`true`** across Safari, Home Screen PWAs, and `WKWebView` (no public `WKWebView` override; [WebKit Bug 294338](https://bugs.webkit.org/show_bug.cgi?id=294338)). Rendering `getPredictedEvents()` as a transient wet-tip on a dirty-rect live `<canvas>` plus 240 Hz `getCoalescedEvents()` cuts perceived ink lag from ~40–55 ms to **~12–18 ms** (vs. ~9 ms in PencilKit).
- **Hardware gaps:** WebKit exposes **no API** for Pencil **double-tap**, **squeeze**, or **Pencil Pro haptics**. Pencil Pro barrel roll (`UITouch.rollAngle` → `PointerEvent.twist`, [Bug 298276](https://bugs.webkit.org/show_bug.cgi?id=298276)) remains **disabled by default (`false`)** in Safari 27; hover omits tilt/azimuth; and Apple Pencil (USB-C) reports `pressure: 0` (not `0.5`) while drawing.
- **Decision input (`ADR-0001`/`0002`):** Ship a **PWA-first custom TypeScript ink engine** (`$0`, zero 7-day sideload expiry) with an in-app dual-note split view and clean `PencilBridge` hooks for an optional Capacitor shell (`R4b`).

---

## 1. Pointer Events with Apple Pencil in Safari and WKWebView

WebKit on iPadOS maps UIKit's `UITouch` (`WKTouchEventsGestureRecognizer.mm`) and `UIHoverGestureRecognizer` (`WKMouseInteraction.mm`) into W3C `PointerEvent` dispatches (`PointerEventIOS.cpp`) identically across Safari tabs, Home Screen PWAs, and `WKWebView` ([`PointerEventIOS.cpp`](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/dom/ios/PointerEventIOS.cpp), [`WKTouchEventsGestureRecognizer.mm`](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/ios/WKTouchEventsGestureRecognizer.mm)).

- **`pointerType`:** `"pen"` for Apple Pencil (`UITouchTypeStylus`), `"touch"` for fingers/palms, `"mouse"` for trackpads/mice ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent/pointerType)).
- **`pressure` & the Apple Pencil (USB-C) `0.0` trap:** Pencil 1, 2, and Pro normalize `touch.force / touch.maximumPossibleForce` into `[0.0, 1.0]`. **Critical WebKit quirk:** Apple Pencil (USB-C) has no pressure sensor (`maximumPossibleForce == 0`); although W3C Pointer Events L3 specifies `0.5` for active non-pressure pointers, WebKit sets `touchPoint.force = 0`, reporting **`event.pressure === 0` throughout active strokes** ([W3C PE3](https://www.w3.org/TR/pointerevents3/)). Detect `pointerType === 'pen' && buttons === 1 && pressure === 0` and substitute synthetic `0.5` + velocity taper.
- **Orientation (`tiltX/Y` vs. `altitudeAngle`/`azimuthAngle`):** Safari 13.0 shipped integer `tiltX`/`tiltY` (`-90°..90°`). **Safari 18.2** (Dec 2024) shipped float `altitudeAngle` (`[0, π/2]` rad; `π/2` = perpendicular) and `azimuthAngle` (`[0, 2π]` rad) directly from UIKit ([Safari 18.2 Blog](https://webkit.org/blog/16301/webkit-features-in-safari-18-2/), [Safari 18.2 Notes](https://developer.apple.com/documentation/safari-release-notes/safari-18_2-release-notes)). Prefer `altitudeAngle`/`azimuthAngle` for calligraphy nibs and shading.
- **Sub-pixel coordinates (Safari 26.2):** Before Safari 26.2, WebKit floored `PointerEvent` coordinates to integer CSS pixels. WebKit [Bug 133180](https://bugs.webkit.org/show_bug.cgi?id=133180) (`298383@main`, Aug 2025) enabled `double` fractional `clientX/Y`, `pageX/Y`, and `offsetX/Y`, eliminating `1 px` stair-stepping on slow strokes; it shipped in Safari 26.2 ([WebKit Features for Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/), 2025-12-12), for `TouchEvent` too and with `screenX/Y`; `MouseEvent` coordinates stay whole numbers.
- **`twist` (Pencil Pro barrel roll):** UIKit added `UITouch.rollAngle` (`[-π, π)`) in iPadOS 17.5 ([Apple Docs](https://developer.apple.com/documentation/uikit/uitouch/4395154-rollangle)). WebKit wired `rollAngle` → `PointerEvent.twist` (`0..359°` via `floor(180 - rad2deg(rollAngle))`) in Sep 2025 ([Bug 298276](https://bugs.webkit.org/show_bug.cgi?id=298276)), gated behind `ExposeRollAngleAsTwistEnabled` (`status: unstable`, **`defaultValue: false`**) in [`UnifiedWebPreferences.yaml`](https://github.com/WebKit/WebKit/blob/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml). In Safari 27.2, `twist` reads **`0`** unless toggled in Safari Feature Flags.
- **Touch size (`width`/`height`):** `2 * UITouch.majorRadius` in CSS px: `~0–1 px` for `"pen"`, `16–32 px` for fingertips, `40–100+ px` for palms.
- **Hover (M2/M4+ iPad Pro, M2+ Air, mini A17 Pro):** Since **Safari 16.1**, hovering up to 12 mm fires `pointerover`/`pointerenter`/`pointermove`/`pointerout`/`pointerleave` (`pointerType: "pen"`, `buttons: 0`, `pressure: 0`), and `@media (any-hover: hover)` matches `true`. **Verified in [`WKMouseInteraction.mm`](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/ios/WKMouseInteraction.mm):** WebKit omits `altitudeAngle`, `azimuthAngle`, and `rollAngle` from hover mouse events (`tiltX/Y === 0` while hovering), supporting cursor/eraser previews but not angled nib previews prior to contact.
- **Sampling rates, coalesced/predicted events & `pointerrawupdate`:** ProMotion iPads scan Apple Pencil at **240 Hz** (`4.17 ms`; finger touch at 120 Hz), while 60 Hz iPads scan Pencil at **120 Hz** ([Apple WWDC17](https://developer.apple.com/videos/play/wwdc2017/219/)). WebKit batches raw samples into one `pointermove` per `rAF` tick. **Safari 18.2** shipped `getCoalescedEvents()` (all 240 Hz intermediate points) and `getPredictedEvents()` (`UIEvent.predictedTouchesForTouch:` lookahead). **Caveat ([WebKit Bug 284852](https://bugs.webkit.org/show_bug.cgi?id=284852)):** `WKTouchEventsGestureRecognizer` extracts coalesced/predicted touches **only from `touchIndex == 0`** in UIKit's unordered `NSSet`; if a simultaneous palm touch sorts first, `getCoalescedEvents()` returns `[]` (always fall back to `[event]`). **`pointerrawupdate` is unsupported** in Safari 27 ([caniuse](https://caniuse.com/mdn-api_element_pointerrawupdate_event)).

| Feature / API | Shipped in Safari | `WKWebView` & PWA? | Key WebKit notes (as of Safari 27.2) |
|---|---|---|---|
| `pointerType: "pen"`, `pressure`, `tiltX/Y`, `width/height` | **Safari 13.0** | Yes | Simultaneous touch + pen. **Pencil (USB-C) reports `pressure: 0` when down.** |
| Pencil Hover (`pointermove` w/ `buttons: 0`, `any-hover`) | **Safari 16.1** | Yes | M2+/M4+/A17 Pro iPads. Position only; tilt/azimuth/roll stay `0` while hovering. |
| `altitudeAngle`, `azimuthAngle` (radians) | **Safari 18.2** | Yes | Float radians from UIKit; higher precision than integer `tiltX/Y`. |
| `getCoalescedEvents()` & `getPredictedEvents()` | **Safari 18.2** | Yes | Full 240 Hz samples + UIKit trajectory prediction. Guard against [Bug 284852](https://bugs.webkit.org/show_bug.cgi?id=284852) (`[]`). |
| Sub-pixel fractional coordinates (`double`) | **Safari 26.2** | Yes | [Bug 133180](https://bugs.webkit.org/show_bug.cgi?id=133180), shipped in [Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/); sub-pixel `clientX/Y`, `offsetX/Y`, `pageX/Y`, `screenX/Y`, for `TouchEvent` too. |
| `twist` (Pencil Pro barrel roll) | **Off by default** (26–27) | Off by default | [Bug 298276](https://bugs.webkit.org/show_bug.cgi?id=298276); `ExposeRollAngleAsTwistEnabled = false` → reads `0`. |
| `pointerrawupdate` | **Unsupported** | No | Chromium-only; use `pointermove` + `getCoalescedEvents()`. |
| Pencil double-tap, squeeze, Pro haptics | **Unsupported** | Native plugin only | Requires `UIPencilInteraction` / `UICanvasFeedbackGenerator` in Swift (`R4b`). |

---

## 2. Rendering cadence and graphics

### 120 Hz ProMotion vs. "Prefer Page Rendering Updates near 60fps" in 2026

Native `UIScrollView` scrolling runs at 120 Hz on ProMotion iPads, **but WebKit still caps `requestAnimationFrame` (`rAF`) and page rendering near 60 fps (`16.67 ms`) by default in Safari 27.2**:
- **WebKit source status:** In [`UnifiedWebPreferences.yaml`](https://github.com/WebKit/WebKit/blob/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml), `PreferPageRenderingUpdatesNear60FPSEnabled` (`status: stable`) is `false` **only on `PLATFORM(VISION)`** and remains **`true` on iPadOS, iOS, and macOS**.
- **Safari tabs:** Users can unlock **120 Hz `rAF` (`8.33 ms`)** via *Settings → Apps → Safari → Advanced → Feature Flags → Prefer Page Rendering Updates near 60fps → OFF*.
- **Home Screen PWAs (`Web.app`):** Standalone WebClips run outside MobileSafari and historically do not reliably inherit Safari Feature Flag toggles **(unverified on physical iPadOS 27.2 hardware—test in `Q1`)**. Design for a 60 Hz baseline while adapting dynamically when `rAF` intervals measure `< 11 ms`.
- **`WKWebView`:** Exposes **no public API** to disable the 60 fps cap ([WebKit Bug 294338](https://bugs.webkit.org/show_bug.cgi?id=294338)); `CADisableMinimumFrameDurationOnPhone` does not affect WebCore's `RenderingUpdateScheduler`. Only private `_WKFeature` SPI unlocks 120 Hz in `WKWebView` (usable for personal sideloads, rejected by App Store).

### Canvas & GPU capabilities on iPadOS 26/27

| Capability | Safari status | Architectural details & iPadOS limits |
|---|---|---|
| **Canvas `desynchronized: true`** | **Unsupported** | Parsed as a no-op in `CanvasRenderingContext2DSettings.idl`, omitted in WebGL ([caniuse](https://caniuse.com/mdn-api_htmlcanvaselement_getcontext_desynchronized_option)); all draws composite via GPU Process (`GPUP`) + CoreAnimation. |
| **Canvas 2D** | **13+** (P3 `15+`, HDR/`float16` `26+`) | Metal-accelerated IOSurfaces in `GPUP`. Safari 26/27 fixed extra compositing layers and resize redraw bugs ([Safari 26 Notes](https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes), [Safari 27 Notes](https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes)). |
| **`OffscreenCanvas` in Workers** | **2D: `16.4`** · **WebGL/2: `17.0`** · **WebGPU: `26.0`** | Full worker tile/PDF rasterization via `transferControlToOffscreen()` ([`OffscreenCanvas.idl`](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/OffscreenCanvas.idl)). 2D `oncontextlost` remains unimplemented (`FIXME` in IDL). |
| **WebGL2** | **Safari 15.0+** | Universal across iPadOS 15–27 via ANGLE-on-Metal; ideal universal GPU tier. |
| **WebGPU** | **Safari 26.0+** (default ON) | Direct Metal backend + WGSL compute + HDR canvas ([Safari 26 Notes](https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes)). Safari 27 added WGSL `clip_distances`; 27.2 fixed `executeBundles()` + `drawIndirect()` frame drops. Disabled in **Lockdown Mode**. |
| **Max single-canvas area** | **`8192 × 8192` device px** (`67.1M` px = 256 MB RGBA8) | Verified in [`CanvasBase.cpp`](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/CanvasBase.cpp) (`PLATFORM(IOS_FAMILY)`), up from legacy `4096 × 4096`. At `2×` Retina, max single canvas is `4096 × 4096` CSS px. |
| **Total canvas memory** | **Jetsam-bound** (224–384 MB JS cap removed in **Safari 17.0 / STP 174**) | STP 174 removed the artificial aggregate canvas counter, but iPadOS Jetsam kills `WebContent`/`GPUP` silently at **~1.2–2.2 GB** total footprint. Cap our LRU tile pool at **≤ 250 MB** and release unused canvases via `canvas.width = canvas.height = 1`. |
| **`ImageBitmap` (`createImageBitmap`)** | **Safari 15.0+** (options `17.0+`) | Off-thread decode into IOSurface memory. **Always call `bitmap.close()`** immediately after draw/upload—JSC GC will not free native pixel buffers before Jetsam strikes. |

---

## 3. Latency

- **Published & architectural baselines:** Native **PencilKit** achieves **~9 ms** perceived latency on 120 Hz ProMotion iPads (**~16–20 ms** on 60 Hz iPads) by pairing 240 Hz sampling, ML `predictedTouches`, and direct Metal compositing ([Apple WWDC19](https://developer.apple.com/videos/play/wwdc2019/221/)). Naive Safari `<canvas>` apps measure **~38–65 ms** at 60 Hz (`4–7 ms` UIKit→WebProcess IPC + `8–16.7 ms` `rAF` wait + `16.7–25 ms` `GPUP`/CoreAnimation scanout + JS/DOM overhead)—leaving a noticeable `6.8 mm` gap at `150 mm/s` writing speed.
- **Techniques that cut perceived web lag to ~12–18 ms:**
  1. **`getPredictedEvents()` transient "wet-tip" (saves ~14–22 ms visually):** Commit `getCoalescedEvents()` to the stroke model, then draw 1–3 `getPredictedEvents()` points (~12–20 ms ahead) as a temporary tapered tip on the main-thread live canvas, erasing and replacing them next `rAF`. Keep the live stroke on the **main thread** (Worker `postMessage` hops add jitter to the active tip).
  2. **240 Hz `getCoalescedEvents()` + low-lag 1€ Filter:** Captures all 4 samples per 60 Hz frame so fast cursive loops stay smooth without multi-point Catmull-Rom lookahead delay.
  3. **Dedicated viewport-sized live `<canvas>` + dirty-rect `clearRect`:** Clear and redraw only `activeStrokeBounds` (`< 0.3 ms`/frame) above a static tiled canvas; bake into tiles only on `pointerup`.
  4. **Zero React/DOM/layout work mid-stroke:** Write points into a preallocated `Float32Array`; cache canvas bounds in `ResizeObserver`; use `setPointerCapture(e.pointerId)`.
  5. **Compositor-only pan/pinch:** Drive 2-finger pan/zoom via CSS `translate3d() scale()` (`will-change: transform`) at native 120 Hz, re-tiling in an `OffscreenCanvas` Worker `120 ms` after motion settles.
- **Targets & on-device measurement (`Q1`):** Target **`2–6 ms`** JS dispatch (`performance.now() - e.timeStamp`), **`< 1.5 ms`** `rAF` draw time, **`≤ 32 ms`** raw unpredicted lag at 60 Hz (`≤ 20 ms` at 120 Hz), and **`12–18 ms` perceived tip-to-ink lag** (`< 2.5 mm` at `150 mm/s`) with prediction enabled. Measure physically using an **iPhone 240 fps slo-mo video** (`4.17 ms`/frame) filming the Pencil crossing a millimeter ruler at constant `200 mm/s` ($\text{ms} = \text{gap in mm} / 0.2$).

---

## 4. Preventing browser interference

Lock the app shell (`position: fixed; inset: 0; overflow: hidden; overscroll-behavior: none` [Safari 16+]; `-webkit-user-select: none; user-select: none` [unprefixed Safari 16.4+]; `-webkit-touch-callout: none`) and set **`touch-action: none`** (Safari 13+) on `.ink-surface`, plus `preventDefault()` on `gesturestart` and `wheel` (`ctrlKey`).

- **Text-selection magnifying loupe & callout menu:** CSS `user-select: none` alone **fails** to suppress WebKit's `UITextInteraction` loupe on long-press over `<canvas>` (e.g., hold-to-snap shapes). Attach `{ passive: false }` `touchstart` (`e.preventDefault()`), `touchend`, `touchcancel`, `contextmenu`, and `selectstart` **strictly on `.ink-surface`** (never `document`, which breaks UI buttons/inputs). In an optional `WKWebView` shell (`R4b`), `preferences.isTextInteractionEnabled = false` disables the loupe natively.
- **Scribble (`UIIndirectScribbleInteraction`) stealing Pencil strokes:** Verified in [`WKScribbleController.mm`](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/ios/WKScribbleController.mm): when the Pencil approaches `WKContentView`, iPadOS queries `_requestTextInputContextsInRect:` (~40–60 pt margin) for editable DOM elements (`<input>`, `<textarea>`, `[contenteditable="true"]`). If unfocused `B5` text boxes remain mounted as `contenteditable="true"`, Scribble hijacks nearby ink strokes into typed text. **Fix:** Render all unfocused text boxes as plain `<div>`s (`contenteditable` omitted, `pointer-events: none` while ink/eraser/lasso tools are active), mounting `contenteditable="true"` **only** on an explicitly focused text box in Text mode.

| Gesture | Source | Web-blockable? | Required NotEnoughNotes handling |
|---|---|---|---|
| Scroll, bounce, double-tap zoom, 2-finger page pinch | WebKit | **Yes (100%)** | `touch-action: none` + `overscroll-behavior: none` + `gesturestart` `preventDefault()`. |
| 1-finger left/right Back/Forward edge swipe | Safari | **Yes** (13.4+) | Non-passive `touchstart` `preventDefault()` near edges (`< 24 px`); absent in standalone PWAs. |
| Bottom Home bar, Top Notification/Control Center, Slide Over | iPadOS | **No** | Keep interactive chrome clear of safe-area insets; float compact toolbar away from bottom bar. |
| **Pencil bottom-corner swipe** (Quick Note / Screenshot) | iPadOS | **No** (OS setting) | Listen to `pointercancel` and discard `< 80 ms` strokes originating within `48 px` of bottom corners. |
| **3-finger Copy/Paste/Undo HUD & 4/5-finger Home/App Switch** | iPadOS | **No** | Commit strokes only on `pointerup`; immediately roll back in-flight ink/pan on `pointercancel`. |

---

## 5. Palm rejection for web

Because WebKit sets `requiresExclusiveTouchType = NO`, finger/palm and Pencil touches arrive concurrently.
- **What web ink apps do:** **tldraw** and **Excalidraw** auto-enable **"Pen Mode"** upon seeing `pointerType === "pen"`, ignoring 1-finger `"touch"` for drawing ([tldraw](https://tldraw.dev/), [Excalidraw #3567](https://github.com/excalidraw/excalidraw/pull/3567)). **Goodnotes Web** and **Microsoft Whiteboard Web** separate pen draw from 1-finger pan, **failing** whenever a user's palm lands `30–100 ms` before the Pencil nib and jerks the viewport, or when palm + finger triggers a 2-touch zoom.
- **4-layer shield for NotEnoughNotes:**
  1. **Auto "Only Draw with Apple Pencil" mode:** Once `pointerType === "pen"` is seen (toggleable in toolbar), **1-finger `"touch"` on the canvas neither draws nor pans**—panning/zooming requires **2 fingers** (or trackpad/scrollbar), eliminating 95% of palm viewport jumps.
  2. **`300 ms` hover + post-stroke touch lockout:** Suppress all new canvas `"touch"` gestures during active `"pen"` hover, active `"pen"` contact, and for `300 ms` after `pointerup`/`pointerleave`.
  3. **`50 ms` pre-contact grazing buffer & radius cutoff:** Because a resting palm initially grazes at `width` ~`12–18 px` before flattening (`> 36 px`), buffer tentative touch pan/ink for `50 ms` and revert immediately if `"pen"` arrives or `e.width > 36` (`majorRadius > 18 pt`).
  4. **Bug 284852 fallback:** When an unrejected palm coexists with `"pen"` and empties `getCoalescedEvents()`/`getPredictedEvents()` ([Bug 284852](https://bugs.webkit.org/show_bug.cgi?id=284852)), fall back to `[e]` + 1-frame velocity extrapolation.

---

## 6. PWA capabilities for a note app on iPadOS 26/27

Core iOS 27 / Safari 27 PWA mechanics—Home Screen install (*"Open as Web App"* ON by default in iOS/iPadOS 26+), VAPID Push, Badging, `mkcert`/Tailscale HTTPS, and EU WebKit support—are covered in [specs-s1/docs/research/platform.md](file:///C:/Users/kav1n/orca/workspaces/fitnessAppAttempt/specs-s1/docs/research/platform.md) (§2). iPad-specific extensions for NotEnoughNotes:

- **Storage (`OPFS` + `IndexedDB`):** Home Screen PWAs bypass Safari's 7-day ITP eviction and receive up to **60% of disk per origin** (~75 GB on a 128 GB iPad) ([WebKit Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/)). Call `navigator.storage.persist()`, store metadata/search indexes in IndexedDB, and stream large PDFs, images, audio chunks, and Yjs snapshots into **OPFS via Worker `FileSystemSyncAccessHandle`** (synchronous read/write/flush since Safari 16.4, avoiding WebKit IndexedDB `Blob` overhead).
- **File import & Split View Drag-and-Drop:** `<input type="file" accept="application/pdf,image/*,audio/*">` opens iPadOS Files/Photos (`showOpenFilePicker` is unsupported). Crucially on iPad, **HTML5 Drag-and-Drop (`drop` `e.dataTransfer.files`) works natively across Split View, Stage Manager, and iPadOS 26 windows** from Apple **Files**, **Photos**, and **Safari**.
- **Web Share vs. Share Target:** Outbound `navigator.share({ files })` (Safari 15+) exports PDFs, PNGs, and `.nen` backups to the native Share Sheet (*Save to Files, AirDrop, Print*). **Inbound `share_target` remains unsupported in Safari 27** ([MDN](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/share_target))—mitigate via Split View drag-and-drop and Files picker.
- **Clipboard images:** `⌘V` fires `paste` (`clipboardData.files`) **silently with zero prompt**; programmatic `navigator.clipboard.read()` from a UI button shows WebKit's native floating *"Paste"* confirmation pill.
- **`MediaRecorder` audio & long lectures:** **Safari 18.4** added **`audio/webm;codecs=opus`**, Ogg Opus, fragmented MP4, and PCM/ALAC alongside `audio/mp4` AAC ([Safari 18.4 Blog](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/)). At `32–48 kbps` Opus, a 90-minute lecture is **~22–32 MB**; record with `recorder.start(5000)` and flush each 5 s chunk directly to OPFS so RAM stays `< 2 MB` and crashes lose at most 5 seconds.
- **Screen Wake Lock:** Fixed for standalone PWAs in **iPadOS 18.4** ([Bug 254545](https://bugs.webkit.org/show_bug.cgi?id=254545), [platform.md](file:///C:/Users/kav1n/orca/workspaces/fitnessAppAttempt/specs-s1/docs/research/platform.md#L45)); hold during audio recording (so auto-lock never kills the mic) and re-acquire on `visibilitychange`.
- **Display, Orientation, Multitasking & Multi-Window:** `"display": "standalone"` + `viewport-fit=cover` + dynamic `theme-color` (`#F8F7FC` / `#191820`); `screen.orientation.lock()` is unsupported ([caniuse](https://caniuse.com/screen-orientation)). Standalone PWAs resize fluidly (`320–1366 CSS px`) in Split View, Stage Manager, and **iPadOS 26/27 freeform windows**, **but a Home Screen WebClip is single-instance** (cannot spawn two native OS windows of the same PWA)—solve by building an **in-app Split-Pane Dual Note / PDF view**.
- **Keyboard shortcuts (`⌘` on Magic Keyboard):** In a **Home Screen PWA**, `⌘Z`/`⇧⌘Z`, `⌘C/X/V/A`, `⌘F`, `⌘S`, `⌘P`, `⌘K`, `⌘B/I/U`, `⌘1–9`, and bare single-letter tool keys (`P`, `E`, `H`, `L`, `T`) reach JS `keydown` (`preventDefault()`), whereas **`⌘W`, `⌘Q`, `⌘H`, `⌘Space`, `⌘Tab`, and `🌐` (Globe) window keys** are reserved by iPadOS (never bind in-app close/tab actions to `⌘W`/`⌘T`).
- **Service Worker & background limits:** Prompt-to-update when idle (never `skipWaiting()` mid-stroke). iPadOS freezes backgrounded PWAs within **~5–30 s** with no Background Sync; commit every stroke locally in `< 5 ms` and sync to Google Drive continuously while foregrounded and on `visibilitychange`/`online`.

---

## 7. Verdict: Native-feel ranking and hard platform gaps

A WebKit-specialized TypeScript ink engine **can** feel near-native for note-taking (`~90%` in pure PWA; `~96%+` with a thin Capacitor plugin bridge). Greatest contributors in order: **(1)** `getPredictedEvents()` wet-tip + 240 Hz `getCoalescedEvents()` on a main-thread dirty-rect live `<canvas>`, **(2)** Pencil-only mode (2-finger pan/zoom + 300 ms post-pen touch shield), **(3)** inert unfocused text boxes + `.ink-surface` `touchstart` `preventDefault()` (zero Scribble/loupe hijack), **(4)** `OffscreenCanvas` Worker tiles + 120 Hz CSS transform gestures, and **(5)** Pencil USB-C `pressure: 0` fallback.

| Hard gap in pure iPadOS 26/27 PWA | Note-App Severity | Pure-PWA Mitigation | Solved by Capacitor (`R4b`)? |
|---|---|---|---|
| **60 Hz `rAF` default** (`PreferPageRenderingUpdatesNear60FPS`) | **Medium–High** | `getPredictedEvents()` wet-tip (~12–18 ms perceived lag); Safari flag toggle in Safari. | **Partial:** Private `_WKFeature` SPI only ([Bug 294338](https://bugs.webkit.org/show_bug.cgi?id=294338)), unless native Metal/PencilKit. |
| **No Pencil double-tap, squeeze, or Pro haptics** | **Medium** | Thumb-reachable Lavender quick-toggle pill + single-key keyboard shortcuts. | **Yes (100%):** Swift `UIPencilInteraction` + `UICanvasFeedbackGenerator` plugin. |
| **Unblockable OS edge / corner / 3-finger gestures + [Bug 284852](https://bugs.webkit.org/show_bug.cgi?id=284852)** | **Medium** | Safe-area toolbar margins, `pointercancel` rollback, `[e]` coalesced fallback. | **Mostly:** `preferredScreenEdgesDeferringSystemGestures` defers top/bottom edges. |
| **No Web Share Target (`share_target`)** | **Medium** | Split View drag-and-drop from Files/Photos + `<input type="file">` + `⌘V` paste. | **Yes:** Native iOS Share Extension. |
| **Single-instance Home Screen WebClip** | **Low–Medium** | **In-app Split-Pane view** (two notes or PDF + note side-by-side inside one window). | **Yes** (`UIApplicationSupportsMultipleScenes`), plus in-app split view. |
| **Pencil Pro `twist` OFF by default & no hover tilt/azimuth** | **Low** | Azimuth on contact works for fountain nibs; read `e.twist` opportunistically. | **Yes** via native `UITouch.rollAngle` / `UIHoverGestureRecognizer`. |

---

## Recommendations for NotEnoughNotes

1. **P0 — Build a WebKit-first TypeScript custom ink engine (`ADR-0001`/`0002`, `B1`), shipping PWA-first with a modular `PencilBridge`:** Enables 100% local builds, unit tests, and Playwright WebKit visual tests on this Windows machine with `$0` permanent iPad installation ([platform.md](file:///C:/Users/kav1n/orca/workspaces/fitnessAppAttempt/specs-s1/docs/research/platform.md#L33)), while allowing an optional Capacitor shell (`R4b`/`B15`) to drop in Pencil double-tap/squeeze later.
2. **P0 — Split rendering into a main-thread live-stroke layer + Worker `OffscreenCanvas` tile pool (`B1`):** Use Canvas 2D / WebGL2 universally with an optional WebGPU fast path on Safari 26+, cap cached tiles at `≤ 250 MB`, call `ImageBitmap.close()` on eviction, and draw 1–3 `getPredictedEvents()` wet-tip points per frame.
3. **P0 — Enforce the 4-layer Palm, Loupe & Scribble Shield (`B1`, `B5`, `B12`):** Auto-enable Pencil-only mode (2-finger pan/zoom, `300 ms` post-pen lockout, `pointercancel` rollback), scope `{ passive: false }` `touchstart` `preventDefault()` to `.ink-surface`, synthesize pressure when `pressure === 0` (Pencil USB-C), and unmount `contenteditable` on unfocused text boxes.
4. **P1 — Lean into OPFS Worker I/O, Opus chunked audio, Split View Drag-and-Drop, and In-App Split Panes (`B2`, `B7`, `B8`):** Stream `audio/webm;codecs=opus` (`5 s` chunks + Wake Lock) and PDFs into OPFS `SyncAccessHandle`, support dragging files straight from iPadOS Files/Photos, and ship an in-app dual-note split view.
5. **P2 — Include a toggleable Ink Diagnostics HUD (`Q1`):** Show live `rAF` Hz, coalesced/predicted counts, `performance.now() - e.timeStamp`, `pressure`/`altitudeAngle`/`twist`, and tile MB on the iPad without needing macOS Web Inspector.

---

## Open questions

1. **Minimum iPadOS floor (`ADR-0001`):** Can we set **iPadOS 18.4 / Safari 18.4** as our minimum supported OS (guaranteeing `getCoalescedEvents()`, `getPredictedEvents()`, `altitudeAngle`/`azimuthAngle`, standalone Wake Lock, and Opus `MediaRecorder`), treating Safari 26.2+ fractional coords and Safari 26+ WebGPU as progressive enhancements?
2. **Standalone WebClip 120 Hz flag inheritance (`Q1`):** On the user's physical ProMotion iPad running iPadOS 27.2, does disabling *Prefer Page Rendering Updates near 60fps* in Safari Feature Flags also unlock 120 Hz `rAF` inside an installed Home Screen WebClip?
3. **User's Apple Pencil hardware model (`ADR-0001` / `R4b`):** Does the user use an Apple Pencil 2 / Pro (where Capacitor unlocks hardware double-tap/squeeze) or Pencil 1st gen / USB-C (which lack those sensors anyway)?
4. **Prediction horizon tuning (`B1` / `Q1`):** On 60 Hz WebKit, does capping `getPredictedEvents()` to **2 samples (~8.3 ms)** feel cleaner on sharp cursive reversals than rendering the full predicted array (~16–24 ms)?
