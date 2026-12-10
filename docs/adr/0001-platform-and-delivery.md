# ADR-0001: Platform and delivery — TypeScript web core, installable PWA first, thin native shell later

- **Status:** accepted (A4 review may amend) · Amended 2026-12-06 (A4)
- **Amended:** 2026-12-06 (coordinator): recognition models and the ONNX Runtime wasm are runtime-cached on opt-in,
  never precached (ADR-0005 §6, ADR-0007 §7)
- **Date:** 2026-12-06
- **Deciders:** coordinator
- **Inputs:** `docs/research/native-hybrid-delivery.md` (R4b), `docs/research/web-pencil-platform.md` (R4a),
  `docs/research/ipad-ux-gestures.md` (R3), `docs/research/sync-drive.md` (R5), `docs/research/ink-and-content-tech.md` (R6)

## Context
- The product is an iPad-first handwriting app. Pencil feel and UI quality are the top priorities.
- The only build machine is Windows 11: no Mac, no Xcode, no admin rights, no Docker/WSL. Budget is $0.
- Everything we ship must be buildable, runnable and screenshot-testable here. Code we cannot run locally (Swift,
  Metal, Flutter iOS plugins) gets written blind and verified only through cloud CI plus a manual sideload.
- Goodnotes and Notability both use custom vector ink engines, not `PKCanvasView` (R4b §3). A custom engine is
  needed whatever the platform.
- WebKit on iPadOS 26/27 delivers Apple Pencil input through Pointer Events (R4a §1):
  - pressure, tilt and hover (Safari 13 / 16.1);
  - `getCoalescedEvents()` (all 240 Hz samples), `getPredictedEvents()` and float `altitudeAngle` /
    `azimuthAngle` (Safari 18.2);
  - sub-pixel coordinates (Safari 26.2).
- Pencil Pro `twist` is off by default, hover carries no tilt, and Apple Pencil (USB-C) reports `pressure: 0`.
- WebKit still caps `requestAnimationFrame` and page rendering near 60 Hz by default in Safari, Home Screen web apps
  and `WKWebView` (`PreferPageRenderingUpdatesNear60FPSEnabled`, WebKit bug 294338). `desynchronized` canvases are
  a no-op. With predicted-tip rendering, perceived ink lag of about 12–18 ms is achievable, against about 9 ms for
  PencilKit (R4a §3).
- Only native code can reach Pencil double-tap/squeeze (`UIPencilInteraction`), Pencil Pro haptics
  (`UICanvasFeedbackGenerator`), system-edge gesture deferral and Keychain-held Google refresh tokens.

## Decision
> Amended 2026-12-06 (A4 F16): decision items 1–6 promoted to `###` subheadings; text unchanged.

### 1. One TypeScript web core contains 100% of product logic and UI
- TypeScript **6.0.x** strict (typescript-eslint 8.74 supports `<6.1`), React **19.3**, Vite **8.4**.
- A custom Canvas2D ink engine (ADR-0002) and Yjs documents (ADR-0003).
- Versions verified on npm on 2026-12-06. B0 pins exact versions in `package.json`.

### 2. Stage A — installable PWA (ships first; required for "done")
- The app is a static site: `index.html`, hashed assets and a service worker built with `vite-plugin-pwa` 2.x and
  Workbox 7.4.
- Users install it with *Share → Add to Home Screen* and it runs standalone.
- The app shell, fonts and icons are precached (≤ 12 MB raw, ADR-0007 §7), so the app starts and works fully
  offline. Recognition models and the ONNX Runtime wasm are downloaded only when the user opts in, into a runtime
  cache that persists offline; they are never precached (ADR-0005 §6).
- Google APIs are **never** cached by the service worker.
- **Browser floor:** Safari / iPadOS **18.4**. Primary target: iPadOS **26/27**. Vite `build.target` =
  `['safari18', 'chrome130', 'firefox130', 'edge130']`.
- Why 18.4: it guarantees coalesced/predicted events, altitude/azimuth, Screen Wake Lock in Home Screen apps and
  `MediaRecorder` with AAC and Opus. Sub-pixel coordinates (26.2) and WebGPU (26) are progressive enhancements.
- **Feature detection, not UA sniffing**, for every optional API (coalesced/predicted events, hover, `twist`,
  OffscreenCanvas, `storage.persist`, Wake Lock). Never rely on `desynchronized`.

### 3. Secondary targets, best effort
- Desktop Safari, Chrome, Edge and Firefox, with mouse, trackpad and Windows pen. This comes "for free", must not
  break, and is our main local test vehicle.
- iPhone is not a design target, but the compact layout (≥ 320 pt wide, ADR-0006) keeps it usable.

### 4. Stage B — optional native shell (task B15)
**It is built only after Stage A is complete, and only with the user's explicit OK.** The OK is needed because the
shell requires a GitHub repo for macOS CI and an Apple ID for signing, both behind the user's login.
- **Capacitor** wraps the same web bundle. npm shows `@capacitor/ios` **9.1.0** on 2026-12-06. R4b researched
  Capacitor 8, so B15 must re-verify every API against the Capacitor 9 docs.
- The shell is a custom `CAPBridgeViewController` plus one local Swift plugin of about 350 LOC. It contains **zero
  business logic**. It adds:
  - `UIPencilInteraction` double-tap and squeeze;
  - `UICanvasFeedbackGenerator` haptics;
  - `preferredScreenEdgesDeferringSystemGestures`;
  - Google OAuth via `ASWebAuthenticationSession` + PKCE, with the refresh token in the Keychain;
  - `beginBackgroundTask` to flush sync on app switch;
  - optionally Apple Vision handwriting recognition.
- The unsigned `.ipa` is built on GitHub Actions `macos-latest` and installed with SideStore (or Sideloadly)
  using the user's own Apple ID.
- The PWA stays installed as the zero-expiry fallback. Both talk to the same Drive folder.

### 5. `PlatformBridge` (ADR-0006) is the only seam between core and native
- Every native capability has a web implementation or a graceful fallback.
- The core never imports Capacitor directly. A `capacitor` bridge module is loaded only when
  `window.Capacitor?.isNativePlatform()` is true.

### 6. Hosting is undecided until the user approves it (task H1)
> Amended 2026-12-09 (coordinator, CP-22): hosting is decided. Kavin chose Cloudflare Pages on the Free plan (H1
> option A, 14:32 UTC) at https://notenoughnotes.pages.dev: a Git-connected project builds the production branch
> `release` (preview branches off), which the coordinator fast-forwards only on Kavin's explicit OK. Netlify (Free)
> stays the documented fallback (`docs/DEPLOY.md`).

- The app needs only static HTTPS hosting; there is no server code.
- Candidates: GitHub Pages, Cloudflare Pages, Netlify (free tiers; each needs the user's account and OK).
- Real-iPad testing before hosting needs a trusted HTTPS origin, for example a LAN dev server with a locally
  trusted certificate that the user installs. The options go to the user at H1.
- Nothing is deployed, tunnelled or published without the user's explicit OK.

## Options considered
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| Swift/SwiftUI + PencilKit | Best latency, all Pencil APIs | 0% testable on Windows; `PKCanvasView` cannot do mixed-media lasso, audio-synced ink, or large PDFs; opaque format | Rejected |
| Swift + custom Metal ink | Best possible ink | Thousands of LOC written blind; macOS CI for every change | Rejected |
| Flutter (Impeller) | 120 Hz | Windows desktop toolchain needs admin MSVC; Dart drops coalesced/predicted touches | Rejected |
| React Native + Skia | JS reuse | 15–28 min macOS builds; no coalesced/predicted touches; custom JSI view needed | Rejected |
| PWA only | 100% testable, instant updates, zero expiry | 60 Hz rAF, no double-tap/squeeze/haptics, hourly OAuth re-consent risk | Stage A |
| **PWA + thin Capacitor shell** | Keeps 100% testability; native hooks where they matter | Shell needs the user's GitHub/Apple ID; 7-day sideload re-signing | **Chosen** |

## Consequences
- **Positive:**
  - The full test pyramid (Vitest + Playwright WebKit/Chromium at iPad viewports) runs on this machine.
  - Updates are instant (service worker).
  - Data and code are shared between the PWA and the shell.
  - One codebase, no Swift drift.
- **Negative / risks (and mitigations):**
  - **60 Hz presentation.** Mitigation: draw wet ink inside the pointer handler, render predicted points, minimise
    per-event work (ADR-0002). Q1 measures. B15 may test the private 120 Hz `WKPreferences` toggle on sideload
    builds only.
  - **No Pencil double-tap/squeeze in the PWA.** Mitigation: a one-tap previous-tool toggle, keyboard shortcuts and
    the radial palette on long-press (ADR-0006).
  - **PWA OAuth renewal (ADR-0004).** Mitigation: local-first editing, never blocked by auth. A non-modal "Reconnect"
    chip appears only when a sync is due. Silent refresh comes from the native shell or a confirmed secretless code
    exchange.
  - **Safari storage eviction in browser tabs.** Mitigation: encourage Home Screen install (onboarding plus a
    Settings card), call `navigator.storage.persist()`, and sync to Drive.
- **Follow-ups:**
  - B0 scaffold.
  - B14 PWA shell (manifest, SW, install UX, update prompt).
  - B15 native shell (user OK).
  - H1 hosting options (user OK).

## Verification
- `npm run ci` is green on Windows (typecheck, lint, unit, build, Playwright WebKit + Chromium).
- Lighthouse-style PWA checks pass: manifest, SW and offline reload in Playwright with the network off.
- The real-iPad checklist (H1) confirms install, offline start, Pencil pressure/tilt/hover, palm rejection and
  storage persistence.

## Amendment log
- 2026-12-06 · A4 F16 · Decision · Promoted decision items 1–6 to `### 1.`…`### 6.` subheadings; text unchanged.
- 2026-12-09 · coordinator (CP-22) · Context, Decision §2 · Sub-pixel coordinates shipped in Safari 26.2, not
  26.0 (WebKit Features for Safari 26.2, https://webkit.org/blog/17640/webkit-features-for-safari-26-2/).
- 2026-12-09 · coordinator (CP-22) · Decision §6 · Hosting decided at H1: Cloudflare Pages (Free plan), production
  branch `release`, preview branches off (`docs/DEPLOY.md`).
