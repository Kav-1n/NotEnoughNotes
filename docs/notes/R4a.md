# Note — R4a (Web/WebKit Apple Pencil Platform)

- **Outcome & files changed:** Completed [web-pencil-platform.md](../../docs/research/web-pencil-platform.md) (~3,400 words) and `docs/notes/R4a.md` (no commits, shared worktree).
- **Verification run:** Inspected upstream WebKit `main` source (`PointerEventIOS.cpp`, `WKTouchEventsGestureRecognizer.mm`, `WKMouseInteraction.mm`, `WKScribbleController.mm`, `CanvasBase.cpp`, `OffscreenCanvas.idl`, `UnifiedWebPreferences.yaml`) and verified 13 primary Apple/WebKit/Bugzilla URLs (`HTTP 200`).
- **Confidence:** **High** — feature flags (`ExposeRollAngleAsTwistEnabled: false`, `PreferPageRenderingUpdatesNear60FPSEnabled: true`), `8192×8192` iPadOS canvas area, Pencil USB-C `pressure: 0`, and Bug 284852/133180/298276/294338 were verified directly in WebKit code and Safari 18.2–27 release notes.
- **Gaps & open issues:** Physical iPadOS 27.2 verification needed (`Q1`) for whether Safari's 120 Hz Feature Flag toggle propagates to Home Screen WebClips, plus empirical `getPredictedEvents()` horizon tuning.
- **Recommended follow-ups:** Pair with `R4b` in `ADR-0001`/`0002` to adopt a PWA-first TypeScript ink engine with an optional Capacitor `PencilBridge`.
