# R4a — Apple Pencil and ink on the web platform (WebKit on iPadOS 26/27)

Read `docs/task-specs/_research-common.md` first; it applies in full. This research decides whether a web-based
ink engine (PWA and/or WKWebView shell) can deliver a native-quality Pencil experience. Verify against primary
sources: WebKit blog and release notes, Safari Technology Preview notes, WebKit Bugzilla, W3C specs, MDN/BCD,
caniuse, Apple developer docs; then credible measurements and developer reports.

Reuse, don't redo: `C:\Users\kav1n\orca\workspaces\fitnessAppAttempt\specs-s1\docs\research\platform.md` is iPhone
PWA research done today (read-only; read its Executive summary and §2). Cite it and extend it for iPad.

**Deliverable:** `docs/research/web-pencil-platform.md` · **Note:** `docs/notes/R4a.md`

## Sections
1. **Pointer Events with Apple Pencil in Safari/WKWebView:** `pointerType`, `pressure`, `tiltX/Y`,
   `altitudeAngle`/`azimuthAngle`, `twist` (barrel roll on Pencil Pro?), `width/height` of touches (palm detection),
   hover events on M2+ iPads, event rates (120/240 Hz), `getCoalescedEvents()` and `getPredictedEvents()` (which
   Safari versions), `pointerrawupdate`. Table with the Safari version each feature shipped in.
2. **Rendering cadence and graphics:** `requestAnimationFrame` at 120 Hz on ProMotion in Safari, in Home Screen web
   apps and in WKWebView (status in 2026 of the "Prefer Page Rendering Updates near 60fps" behaviour); canvas
   `desynchronized` support; OffscreenCanvas (2D/WebGL) in workers; WebGL2; WebGPU in Safari 26/27; canvas size and
   total canvas memory limits on iPadOS; ImageBitmap/createImageBitmap costs.
3. **Latency:** any published measurements of stylus latency in web apps vs PencilKit/native; techniques that help
   (prediction, coalesced events, drawing the live stroke on a dedicated small canvas, avoiding layout, compositor
   layers); realistic numbers we should target and how to measure them on device.
4. **Preventing browser interference:** `touch-action`, `user-select`, `-webkit-touch-callout`, double-tap zoom,
   page pinch-zoom, overscroll/rubber-banding, text-selection loupe, Scribble capturing Pencil input over a canvas (and
   the fixes), context-menu long-press. Which iPadOS system gestures a web page cannot block (edges, 3/4/5-finger,
   Pencil corner swipes) and which it can.
5. **Palm rejection for web:** pointerType filtering, touch size, timing heuristics, failure modes, what web ink apps
   (tldraw, Excalidraw, Microsoft Whiteboard, Goodnotes web, others) do.
6. **PWA capabilities for a note app on iPadOS 26/27:** storage (OPFS incl. sync access handles in workers,
   IndexedDB, quotas, `persist()`, eviction rules for Home Screen apps), file import (input, drag and drop from Files
   and Photos, paste), Web Share with files, Share Target (supported?), clipboard images, MediaRecorder audio formats
   and long recordings, wake lock, keyboard shortcuts Safari reserves (which ⌘ combos reach the page), status bar and
   display modes, orientation, Split View/Stage Manager resizing, multiple windows, service-worker update behaviour,
   background execution limits.
7. **Verdict:** can a web ink engine on iPad feel native? List the specific techniques that get closest, the hard gaps
   (e.g., no Pencil double-tap/squeeze on the web), and their severity for a note-taking app.
