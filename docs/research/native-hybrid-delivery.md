# Native & Hybrid iPad Delivery from a Windows-Only Machine

_Research date: 2026-12-06 · Task: R4b · Target OS baseline: iPadOS 27.2 / Safari 27 (legacy floor: iPadOS 26.7.x / 18.4+)_

## Executive summary

- **Adopt a dual-track "Web Core + Thin Capacitor 8 Shell" (`ADR-0001`):** Build 100% of UI, vector ink, Yjs CRDTs, PDF/audio, and storage in **TypeScript + React + Vite**, shipping day one as a **permanent, $0 Home Screen PWA** and wrapping in **Capacitor 8 (Swift Package Manager)** (~350 Swift LOC, ~4 min GitHub Actions build) for native iPad hardware hooks.
- **Native Swift, Flutter, and React Native fail our Windows constraint:** Swift/PencilKit and Swift/Metal have **0% Windows testability**, burning cloud macOS CI minutes blind. Flutter Windows desktop requires Admin MSVC C++ tools (absent here) and drops iOS `coalescedTouches`/`predictedTouches` in standard Dart pointer streams. React Native + Skia burns 15–28 min per macOS CI build (<10 builds/mo on private GitHub Free) and needs custom C++/JSI views for 240 Hz Pencil fidelity.
- **What Capacitor adds over iPad PWA:** `UIPencilInteraction` (**double-tap** + Pencil Pro **squeeze/`hoverPose`**, [Apple Docs](https://developer.apple.com/documentation/uikit/uipencilinteraction)), **`UICanvasFeedbackGenerator`** barrel haptics, **`preferredScreenEdgesDeferringSystemGestures`**, **PKCE Google OAuth (`ASWebAuthenticationSession`)** with Keychain **refresh tokens** (zero client secret/backend), and ~30s **`beginBackgroundTask`** sync flush.
- **`WKWebView` 120 Hz caveat:** Both Home Screen PWAs and `WKWebView` cap `requestAnimationFrame` at **60 Hz** via WebKit's `PreferPageRenderingUpdatesNear60FPSEnabled` ([Bug 173434](https://bugs.webkit.org/show_bug.cgi?id=173434), [Bug 294338](https://bugs.webkit.org/show_bug.cgi?id=294338)). No public override exists; personal sideload builds can test a `#if SIDELOAD_PRIVATE_120HZ` private `WKPreferences` toggle.
- **Skip `PKCanvasView`:** Goodnotes and Notability use **custom vector + Metal engines** because `PKCanvasView` uses an opaque protobuf format, blocks custom shaders, cannot lasso mixed text/images/PDFs, and OOMs on multi-page PDFs unless recycled.
- **$0 sideloading via SideStore + StosVPN:** Refreshes 7-day Personal Team signatures on-device over Wi-Fi without weekly PC tethering; shared Google Drive sync keeps the PWA ready as a zero-expiry fallback.

---

## 1. Options compared for an iPad handwriting app

Baseline iOS code-signing, free CI quotas, and Personal Team restrictions verified today in sibling research (`C:\Users\kav1n\orca\workspaces\fitnessAppAttempt\specs-s1\docs\research\platform.md` §1, 2026-12-06; primary sources: [Apple Account Help](https://developer.apple.com/help/account/basics/about-your-developer-account/), [GitHub Actions Billing](https://docs.github.com/billing/managing-billing-for-github-actions/about-billing-for-github-actions), [Codemagic Pricing](https://docs.codemagic.io/billing/pricing/)) hold identically on iPadOS 27.2—with **five major iPad handwriting deltas** analyzed below the matrix.

### Cross-option comparison matrix (scored 1 = poor/blocked to 5 = best-in-class under our constraints)

| Dimension | (a) Swift / SwiftUI + PencilKit | (b) Swift + Custom Metal Ink | (c) Capacitor 8 + Thin Swift Plugins | (d) Flutter (Impeller) | (e) React Native (+ Skia / PK wrapper) | (f) PWA Only (Safari 27 Home Screen) |
|---|---|---|---|---|---|---|
| **1. Pencil latency & hardware features** | **5/5** — ~9 ms; 120 Hz; 240 Hz coalesced + predicted; double-tap, squeeze, hover, barrel roll, haptics, OS palm rejection. | **5/5** — ~9 ms; full 120 Hz `MTKView` + 240 Hz `UITouch`; full `UIPencilInteraction` + barrel roll; custom shaders. | **4/5** — 240 Hz coalesced + predicted in JS; **60 Hz** `rAF` default (120 Hz only via private flag for sideload); **full** tap/squeeze/hoverPose/haptics via Swift plugin. | **3/5** — 120 Hz Impeller, hover/pressure/tilt, **drops** `coalescedTouches`, `predictedTouches` & `rollAngle` unless custom Swift channel/PlatformView written. | **2.5/5** — JS bridge lags; RNGH `stylusData` lacks coalesced/predicted/`rollAngle`; needs custom C++/JSI view or opaque `PKCanvasView` wrapper. | **3/5** — 240 Hz coalesced + predicted Pointer Events + hover/tilt/twist, **60 Hz** `rAF` cap; **no** double-tap, **no** squeeze, **no** Pencil haptics, **no** edge deferral. |
| **2. CI build from Windows** | **3.5/5** — GH Actions `macos-latest` (~3–5 min); public = $0 unlimited; private = ~193 min/mo (~40 builds). | **3.5/5** — GH Actions `macos-latest` (~4–6 min Metal shaders + Swift); ~35 builds/mo private. | **4.5/5** — Web builds locally in <5s; macOS CI needed **only** when Swift changes (~3.5–5 min SPM build). | **3/5** — ~8–14 min per iOS archive (CocoaPods + Dart AOT); ~15–20 builds/mo private; Codemagic 500 min/mo M2 helps. | **1.5/5** — ~15–28 min per cold/semi-cached iOS build (Pods + Hermes + C++ Fabric + Skia); **<10 builds/mo** private. | **5/5** — **Zero macOS CI**; builds locally on Windows Node 26 in <5s. |
| **3. Testability on Windows 11 (no Mac, no Admin)** | **1/5** — **0%.** Cannot compile SwiftUI/UIKit/PencilKit, run unit/UI tests, or take screenshots on Windows. | **1/5** — **0%.** Metal & UIKit do not exist on Windows; shader & geometry bugs found only after CI + sideload. | **5/5** — **95%+** runs locally in Vitest + Playwright (Chromium & WebKit at iPad viewports); tiny Swift shim mocked in TS. | **2.5/5** — Dart unit tests run, **but** Flutter Windows desktop requires Admin MSVC C++ SDK (missing here); Flutter Web uses CanvasKit, not iOS Impeller/plugins. | **2/5** — Jest unit tests only; Expo Go cannot run custom Pencil/Skia native code; RN Web diverges sharply from Skia/Fabric. | **5/5** — **100%** of shipped code runs locally in Vitest + Playwright on Windows without Admin. |
| **4. $0 deployment to user's iPad** | **2.5/5** — Unsigned `.ipa` -> Sideloadly / AltStore / SideStore (**7-day expiry**, **3-app cap**, Developer Mode reboot). | **2.5/5** — Same Personal Team sideload constraints (7-day expiry, 2–3 usable app slots). | **4/5** — Sideload `.ipa` (SideStore auto-refresh) **plus** identical codebase runs permanently as $0 PWA fallback! | **2.5/5** — Sideload `.ipa` only (7-day expiry, 3-app cap); Flutter Web fallback has degraded mobile Safari UX. | **2/5** — Sideload `.ipa` only (EAS free tier refuses physical-device builds without $99/yr Apple Dev; must self-run `xcodebuild` on GH Actions). | **5/5** — **Permanent** `Share → Add to Home Screen`; zero expiry, no app cap, no Apple ID/2FA tool login. |
| **5. Update story ($0)** | **2/5** — Every UI/bug fix needs macOS CI `.ipa` + SideStore/Sideloadly re-install; weekly profile refresh. | **2/5** — Every fix needs macOS CI `.ipa` + re-sideload; weekly profile refresh. | **4/5** — Native Swift changes need CI `.ipa`; web bundle can update OTA or instantly via PWA origin; 7-day profile refresh via SideStore. | **2/5** — Full `.ipa` rebuild + re-sideload (Shorebird code-push iOS has free-tier limits & paid scaling). | **2.5/5** — Metro/OTA JS updates possible if self-hosted, but native module edits need 20-min CI + re-sideload; 7-day expiry remains. | **5/5** — **Instant** atomic Service Worker update on reload; zero re-signing. |
| **6. Google Drive OAuth ($0, serverless)** | **5/5** — Native iOS OAuth client + PKCE + `ASWebAuthenticationSession` -> Keychain `refresh_token` (no secret). | **5/5** — Same native iOS OAuth + PKCE + Keychain `refresh_token`. | **5/5** — Swift plugin runs `ASWebAuthenticationSession` + PKCE -> Keychain `refresh_token` handed to web Drive sync engine. | **4.5/5** — `flutter_appauth` / `google_sign_in` (`ASWebAuthenticationSession` + Keychain `refresh_token`). | **4.5/5** — `react-native-app-auth` (`ASWebAuthenticationSession` + Keychain `refresh_token`). | **2.5/5** — Pure SPA lacks client secret -> GIS Token Model gives **1-hr `access_token` only** (no refresh token; periodic re-auth tap). |
| **7. Background sync** | **3.5/5** — `beginBackgroundTask` (~30s on close) + opportunistic `BGTaskScheduler` (no silent APNs push on $0 team). | **3.5/5** — Same `beginBackgroundTask` (~30s) + opportunistic `BGTaskScheduler`. | **3.5/5** — Swift `beginBackgroundTask` keeps `WKWebView` / native uploader alive ~30s on app switch; `BGTaskScheduler` optional. | **3/5** — `workmanager` / `beginBackgroundTask` (background Dart isolate spin-up overhead). | **3/5** — `react-native-background-fetch` / `beginBackgroundTask`. | **2.5/5** — No WebKit Background Sync API; JS freezes ~5–30s after lock; relies on `visibilitychange` / `pagehide` / `online` outbox flush. |
| **8. File system access** | **5/5** — Full sandbox `FileManager`, memory-mapped PDFs, `UIDocumentPickerViewController`, "Open in…" Share/Files integration. | **5/5** — Full sandbox `FileManager`, `mmap` tile caches, native Files.app integration. | **4.5/5** — Fast Worker OPFS/IndexedDB **plus** `@capacitor/filesystem` & native `UIDocumentPicker` / Share inbound PDF handler. | **4/5** — `path_provider` + `file_picker` native sandbox I/O. | **4/5** — `expo-file-system` / `react-native-fs` + document picker. | **3.5/5** — Standalone OPFS (`createSyncAccessHandle`) + IndexedDB up to **60% disk** (exempt from 7-day ITP wipe); `<input type="file">` + Web Share L2 only (no Files.app "Open With" target). |
| **9. Maintainability (from Windows)** | **1.5/5** — Blind Swift coding without Xcode LSP/Simulator/Instruments; locked out of web/desktop reuse; opaque `PKDrawing` lock-in. | **1/5** — Highest complexity (~5,000+ LOC Metal tessellation + spatial index + PDF engine) written **100% blind** via cloud CI logs. | **5/5** — Strict TypeScript monorepo + ~350 LOC audited Swift bridge; full Playwright visual regression + instant local dev loop. | **3/5** — Clean Dart codebase, but custom Swift Pencil bridges cannot be compiled or debugged locally on Windows. | **2/5** — Highest dependency churn (Pods + Xcode 26 + Reanimated + Skia + JSI C++ glue) breaking frequently on remote CI. | **5/5** — Zero native build chain; single TypeScript/Vite codebase. |
| **10. Licences** | **4.5/5** — Apple Xcode SDK SLA (proprietary OS lock-in, $0 to compile). | **4.5/5** — Apple Xcode SDK SLA ($0). | **5/5** — **MIT** (`@capacitor/*`), Apache-2.0 (`AppAuth-iOS` if used). | **5/5** — **BSD-3-Clause** (Flutter + Impeller), MIT/BSD plugins. | **5/5** — **MIT** (RN, `@shopify/react-native-skia`, RNGH, Reanimated). | **5/5** — Open web standards + MIT/Apache-2.0 npm packages. |
| **Weighted Verdict** | **Eliminated** (untestable on Win + `PKCanvasView` limits) | **Eliminated** (impossible to build/debug Metal ink blind on Win) | **#1 Winner (Phase 4B Shell)** paired with **(f)** | **Eliminated** (no Win MSVC + dropped coalesced Pencil events) | **Eliminated** (CI burn + bridge latency + untestable iOS code) | **#1 Co-Winner (Phase 4A Core & Fallback)** |

### Key iPad & handwriting deltas extending `platform.md` §1

1. **Cloud macOS CI math in late 2026:** GitHub Actions bills standard `macos-latest` (M1/M2 3–4 core) at **$0.062/min** vs **$0.006/min** Linux (~10.33×), drawing from GitHub Free's $12/month pool (**~193 macOS min/month** private; **unlimited $0** public; larger `macos-xl` M2 Pro at $0.102/min is paid-only) ([GitHub Actions Billing](https://docs.github.com/billing/managing-billing-for-github-actions/about-billing-for-github-actions)). Codemagic's free tier adds **500 min/month** on Mac mini M2 ([Codemagic Pricing](https://docs.codemagic.io/billing/pricing/)). Capacitor 8 SPM compiles in **~3.5–5 min** (~40 private GH builds + ~100 Codemagic builds/month) and rebuilds **only** when `ios/` Swift changes—unlike Swift-only (every UI edit) or RN + Skia (15–28 min/build). Per `platform.md` §1, **Expo EAS Build's free tier** refuses physical-device `.ipa`s without $99/yr Apple Dev, requiring `xcodebuild` on GH Actions anyway.
2. **Late-2026 $0 sideloading (`SideStore` + `StosVPN`):** Personal Team limits remain **7-day expiry**, **3 active sideloaded apps/device**, **10 App IDs/week**, **Developer Mode** reboot, and **no APNs Push / App Groups / Associated Domains** ([Apple Supported Capabilities](https://developer.apple.com/help/account/reference/supported-capabilities-ios/)). Unlike Sideloadly ([sideloadly.io](https://sideloadly.io/)) or classic AltStore ([faq.altstore.io](https://faq.altstore.io/)), which need weekly PC contact, **SideStore** ([sidestore.io](https://sidestore.io/)) + free App Store loopback app **StosVPN** (or **LocalDevVPN**) re-signs **on-device over Wi-Fi**, automatable via an iPadOS **Shortcuts Personal Automation** (*Start StosVPN → Wait 10s → Refresh All Apps → Stop StosVPN*). SideStore uses 1 of the 3 slots (leaving 2) and requires initial Windows USB setup + user Apple ID login (burner Apple ID advised; agents never touch credentials).
3. **Serverless Google Drive OAuth ($0, no backend):**
   - **Web GIS Token Model (PWA):** Lacks a confidential `client_secret`; `initTokenClient` returns only a **1-hr `access_token` (no `refresh_token`)**, needing periodic user re-auth taps.
   - **Native iOS OAuth Client ID (Capacitor/Swift/Flutter/RN):** Per [RFC 8252](https://datatracker.ietf.org/doc/html/rfc8252) and [Google Native OAuth Docs](https://developers.google.com/identity/protocols/oauth2/native-app), iOS clients are **public clients**: **no `client_secret`**, **Team ID / App Store ID optional** in Google Cloud Console (only **Bundle ID** required), and `ASWebAuthenticationSession` + **PKCE (`S256`)** (`com.googleusercontent.apps.<CLIENT_ID>:/oauthredirect`) yields a Keychain **`refresh_token`**.
   - **7-day OAuth trap:** Google Console projects in **"Testing"** expire refresh tokens after **7 days**. Publishing to **"In production"** with the non-sensitive `drive.file` scope gives long-lived refresh tokens with zero CASA audit fees.

---

## 2. Capacitor 8 specifics for an iPad ink shell

### Version, deployment target & Swift Package Manager (SPM)

- **Current release (late 2026):** **Capacitor 8** (`@capacitor/core` / `@capacitor/ios` `8.x`), requiring **Node.js 22+** (Node 26 LTS is installed on this machine) and **Xcode 26+** on the macOS CI runner, with a minimum deployment target of **iOS/iPadOS 15.0** ([Capacitor 8 Updating Guide](https://capacitorjs.com/docs/updating/8-0)). For NotEnoughNotes, set the Xcode project's `IPHONEOS_DEPLOYMENT_TARGET` to **`18.4`** (or **`26.0`**, matching Safari 18.4+ Wake Lock & Pencil Pro APIs) and guard newer symbols with `if #available(iOS 17.5, *)` / `if #available(iOS 26.0, *)`.
- **SPM is now default:** `npx cap add ios` in Capacitor 8 generates **`ios/App/App.xcodeproj`** wired to **`ios/App/CapApp-SPM/Package.swift`** instead of CocoaPods (`Podfile` / `App.xcworkspace`) ([Capacitor iOS Docs](https://capacitorjs.com/docs/ios)). Eliminating `pod install` removes Ruby/CocoaPods breakages on macOS runners and cuts CI setup time by ~1.5–3 minutes.

### Custom `CAPBridgeViewController` & Swift plugin authoring

Deep `WKWebView` setup, gesture deferral, and `UIPencilInteraction` belong in a custom `CAPBridgeViewController` subclass (`ios/App/App/NotEnoughNotesViewController.swift`) plus an inline local plugin conforming to `CAPBridgedPlugin` (no separate npm package needed) ([Capacitor Custom Native iOS Code](https://capacitorjs.com/docs/ios/custom-code)):

```swift
import UIKit
import WebKit
import Capacitor

class NotEnoughNotesViewController: CAPBridgeViewController {

    // 1. Defer iPadOS Home indicator, Control Center & Multitasking edge swipes while writing
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge {
        return .all
    }

    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let config = super.webViewConfiguration(for: instanceConfiguration)
        config.allowsInlineMediaPlayback = true

        #if SIDELOAD_PRIVATE_120HZ
        // Sideload-only opt-in: disable WebKit's 60fps throttle via private WKPreferences feature list.
        // NEVER enable for App Store / TestFlight submissions (private selector rejection risk).
        unlockPrivate120HzIfAvailable(config.preferences)
        #endif

        return config
    }

    override open func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        let wv = super.webView(with: frame, configuration: configuration)
        wv.allowsLinkPreview = false                        // Stop long-press URL/image peek popovers
        wv.allowsBackForwardNavigationGestures = false      // Stop edge-swipe history navigation
        wv.scrollView.bounces = false                       // Stop rubber-band page bounce during ink
        wv.scrollView.alwaysBounceVertical = false
        wv.scrollView.alwaysBounceHorizontal = false
        wv.scrollView.contentInsetAdjustmentBehavior = .never // Let CSS env(safe-area-inset-*) own geometry
        wv.scrollView.minimumZoomScale = 1.0
        wv.scrollView.maximumZoomScale = 1.0
        wv.scrollView.pinchGestureRecognizer?.isEnabled = false // Let our canvas own 2-finger zoom/pan
        return wv
    }

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(PencilShellPlugin())
    }
}
```

### `WKWebView` settings that matter for ink

1. **120 Hz ProMotion (`PreferPageRenderingUpdatesNear60FPSEnabled`):**
   - **No public API:** On 120 Hz iPad Pros, WebKit defaults internal `PreferPageRenderingUpdatesNear60FPSEnabled = true`, capping `requestAnimationFrame` at **60 fps (16.67 ms)** ([WebKit Bug 173434](https://bugs.webkit.org/show_bug.cgi?id=173434), [Bug 294338](https://bugs.webkit.org/show_bug.cgi?id=294338)). `CADisableMinimumFrameDurationOnPhone` only affects native `CADisplayLink`/`UIView` layers, and Safari's *Feature Flags → Prefer Page Rendering Updates near 60fps* toggle is not reliably inherited by Home Screen WebClips or `WKWebView`.
   - **240 Hz input stays intact:** `WKWebView` still delivers full 240 Hz Apple Pencil `PointerEvent.getCoalescedEvents()` and `getPredictedEvents()`, preserving stroke curve fidelity even at 60 Hz display ticks.
   - **Private override for $0 sideloading:** Embedders (`wry`/Tauri patches) iterate `WKPreferences._features` and call `_setEnabled:false` for `PreferPageRenderingUpdatesNear60FPSEnabled`. Since sideloaded `.ipa`s skip App Review, guard this behind `-DSIDELOAD_PRIVATE_120HZ` with `responds(to:)` checks (strip for App Store). *Verify on physical iPadOS 27.2 hardware in `B15`.*
2. **Bounce, zoom, link previews & insets:** Pair the `NotEnoughNotesViewController` overrides above with `<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">` and CSS `touch-action: none; -webkit-user-select: none; -webkit-touch-callout: none` to eliminate rubber-banding, viewport zoom drift, and long-press callouts under resting palms.

### Bridging iPadOS hardware, Auth & Background APIs in `PencilShellPlugin`

| Native API | iPadOS Floor | How Capacitor Swift plugin bridges it & gotchas |
|---|---|---|
| **`UIPencilInteraction`** (Double-tap & Squeeze) | Tap: 12.1+<br>Squeeze: **17.5+** | Attach `UIPencilInteraction` to `bridge?.webView` ([Apple Docs](https://developer.apple.com/documentation/uikit/uipencilinteraction)). Implement `pencilInteraction(_:didReceiveTap:)` and `pencilInteraction(_:didReceiveSqueeze:)`. Read `UIPencilInteraction.preferredTapAction` / `preferredSqueezeAction` (respect `.ignore` and `.showContextualPalette`!). Forward `squeeze.phase` (`began`/`changed`/`ended`/`cancelled`) and `squeeze.hoverPose` (`location`, `zOffset`, `azimuthAngle`, `altitudeAngle`, `rollAngle`) via `notifyListeners("pencilSqueeze", data: ...)` (<1 ms main-thread dispatch) so React spawns a radial tool arc right under the hovering Pencil tip. |
| **Hover (`UIHoverGestureRecognizer`)** | 16.1+ (`rollAngle` / `zOffset`: 17.5+) | Safari/WKWebView already fires DOM `pointermove` (`pointerType === "pen"`, `pressure === 0`, `Buttons === 0`) during M2+/Pencil Pro hover. Add a non-cancelling `UIHoverGestureRecognizer` (`cancelsTouchesInView = false`) **only** if R4a finds WebKit omits `zOffset` (hover height `0.0–1.0`) or `rollAngle` on hover events. |
| **System Edge Deferral** | 11.0+ | Override `preferredScreenEdgesDeferringSystemGestures -> .all` on `NotEnoughNotesViewController` ([Apple Docs](https://developer.apple.com/documentation/uikit/uiviewcontroller/preferredscreenedgesdeferringsystemgestures)). First swipe from top/bottom edge shows a dimmed grabber instead of yanking the user out of their notebook; second swipe exits. |
| **Haptics (`UICanvasFeedbackGenerator`)** | **17.5+** (Pencil Pro) / 10+ (iPad if equipped) | Note: iPads lack an iPhone Taptic Engine, **but Apple Pencil Pro has a built-in haptic actuator in the barrel!** Calling `UICanvasFeedbackGenerator(view: webView).alignmentOccurred(at: point)` and `.pathCompleted(at: point)` ([Apple Docs](https://developer.apple.com/documentation/uikit/uicanvasfeedbackgenerator)) delivers crisp physical barrel ticks when snapping shapes, straightening lines, or aligning text boxes. |
| **Keychain Services** | 15.0+ | Use `SecItemAdd` / `SecItemCopyMatching` / `SecItemUpdate` ([Apple Keychain Docs](https://developer.apple.com/documentation/security/keychain-services)) with `kSecClassGenericPassword` and `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`. **Fully supported on $0 Personal Teams** (avoid `kSecAttrAccessGroup` / Keychain Sharing, which needs paid App ID entitlements). Survives 7-day SideStore re-signing as long as Bundle ID stays constant. |
| **Google OAuth (`ASWebAuthenticationSession`)** | 12.0+ | Generate 32-byte `CryptoKit` PKCE `code_verifier` + SHA-256 `code_challenge`. Open `ASWebAuthenticationSession` ([Apple Docs](https://developer.apple.com/documentation/authenticationservices/aswebauthenticationsession)) to `https://accounts.google.com/o/oauth2/v2/auth` (`response_type=code`, `scope=https://www.googleapis.com/auth/drive.file`, `access_type=offline`, `code_challenge_method=S256`) with `callbackURLScheme: "com.googleusercontent.apps.<IOS_CLIENT_ID>"`. Register that scheme under `CFBundleURLTypes` in `Info.plist`. Exchange code natively via `URLSession` to `https://oauth2.googleapis.com/token`, store `refresh_token` in Keychain, and hand only short-lived `access_token`s to JS (`refreshAccessToken()` plugin method). |
| **Background Sync (`beginBackgroundTask` vs `BGTaskScheduler`)** | 13.0+ | **Primary:** Hook `NotificationCenter` `UIApplication.didEnterBackgroundNotification` and call `UIApplication.shared.beginBackgroundTask` (~25–30s execution grace, **0 entitlements needed, 100% reliable on free Personal Teams**) to let the sync queue finish uploading dirty notebook deltas to Drive when the user closes the app. **Secondary:** Register `BGAppRefreshTask` (`BGTaskSchedulerPermittedIdentifiers` in `Info.plist`, [Apple Docs](https://developer.apple.com/documentation/backgroundtasks/bgtaskscheduler)), but treat it as best-effort bonus only—iPadOS throttles it heavily and kills background launches if a 7-day Personal Team profile expires. |

### Building an unsigned `.ipa` on GitHub Actions & binary size

With Capacitor 8's SPM layout (`App.xcodeproj`, no CocoaPods), an unsigned release `.ipa` compiles on `macos-latest` in **~3.5–5 minutes**:

```yaml
name: Build Unsigned iPadOS IPA
on:
  workflow_dispatch:
  push:
    paths: ['ios/**', 'package.json', 'capacitor.config.ts']

jobs:
  ios-unsigned:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '26', cache: 'npm' }
      - run: npm ci
      - run: npm run build
      - run: npx cap sync ios
      - name: Resolve SPM & Build Unsigned Release App
        run: |
          xcodebuild -resolvePackageDependencies -project ios/App/App.xcodeproj
          xcodebuild clean build \
            -project ios/App/App.xcodeproj \
            -scheme App \
            -configuration Release \
            -sdk iphoneos \
            -derivedDataPath build \
            CODE_SIGNING_ALLOWED=NO \
            CODE_SIGNING_REQUIRED=NO \
            CODE_SIGN_IDENTITY="" \
            AD_HOC_CODE_SIGNING_ALLOWED=NO
      - name: Package Payload into Unsigned IPA
        run: |
          mkdir -p build/Payload
          cp -R build/Build/Products/Release-iphoneos/App.app build/Payload/
          cd build && zip -qry NotEnoughNotes-unsigned.ipa Payload
      - uses: actions/upload-artifact@v4
        with:
          name: NotEnoughNotes-unsigned-ipa
          path: build/NotEnoughNotes-unsigned.ipa
```

- **Resulting app size:** Because `WKWebView` lives in iPadOS itself, `Capacitor.xcframework` + `Cordova.xcframework` + ~350 LOC of Swift compile to **~3–5 MB compressed**; adding our Vite/React/PDF.js/Yjs web bundle yields a total `.ipa` download of **~6–12 MB** (**~18–30 MB** uncompressed on disk)—smaller than Flutter (~22–35 MB `.ipa`) or React Native + Skia (~25–40 MB `.ipa`).

---

## 3. PencilKit capabilities, limits, and how leaders build ink

### Tool inventory & iOS 17 / 18 / 26 / 27 additions

PencilKit (`import PencilKit`, [Apple PencilKit Docs](https://developer.apple.com/documentation/pencilkit)) provides `PKCanvasView` (a `UIScrollView` subclass) and the floating `PKToolPicker`:
- **Built-in `PKInkingTool.InkType` brushes ([Apple Docs](https://developer.apple.com/documentation/pencilkit/pkinkingtool)):**
  - Classic (iOS 13+): `.pen` (pressure/speed ballpoint), `.pencil` (textured tilt-shading graphite), `.marker` (translucent chisel highlighter).
  - iOS 17 additions: `.monoline` (uniform technical width), `.fountainPen` (expressive variable-width nib), `.watercolor` (wet-edge pigment bleed), `.crayon` (waxy grain).
  - **iPadOS 26+ additions (shipped Sep 2025, current in 27.2):** **`.reed`** (traditional cut-reed/bamboo calligraphy pen with stroke-angle presets responding to azimuth/barrel roll) and **HDR Ink** (`colorMaximumLinearExposure > 1.0` on `PKToolPicker` / `PKCanvasView` for luminous strokes on Tandem OLED iPad Pros).
- **`PKToolPickerCustomItem` (iPadOS 18.0+, [Apple Docs](https://developer.apple.com/documentation/pencilkit/pktoolpickercustomitem)):** Allows inserting custom non-PencilKit tools (e.g., shape tool, laser pointer, sticker stamp, tape) into the system floating palette with dynamic `imageProvider` icons, color/width controls, and automatic Pencil Pro squeeze palette support. **Catch:** Whenever a `PKToolPickerCustomItem` is selected, `PKCanvasView` **disables its own drawing**, requiring you to intercept `UITouch` and render custom strokes yourself anyway.
- **Eraser modes (`PKEraserTool`, [Apple Docs](https://developer.apple.com/documentation/pencilkit/pkerasertool)):** `.vector` (deletes entire intersecting stroke objects), `.bitmap` (pixel-masks partial strokes), and `.fixedWidthBitmap` (iOS 16.4+, constant screen/canvas pixel width).

### Access to stroke data

Since iOS 14+, `PKDrawing.strokes` exposes `[PKStroke]`, where each `PKStroke` provides:
- `ink` (`inkType`, `color`), `transform` (`CGAffineTransform`), `renderBounds`, and `mask` (`UIBezierPath?` created when partially erased by a bitmap eraser).
- `path` (`PKStrokePath`, [Apple Docs](https://developer.apple.com/documentation/pencilkit/pkstrokepath)): uniform cubic B-spline control points of `PKStrokePoint` ([Apple Docs](https://developer.apple.com/documentation/pencilkit/pkstrokepoint)), exposing `location`, `timeOffset`, `size`, `opacity`, `force`, `azimuth`, `altitude`, and `secondaryScale` (used by watercolor/reed/barrel-roll brushes).
- **Serialization trap:** `PKDrawing.dataRepresentation()` outputs an **undocumented, versioned Apple protobuf binary** that expands as new OS inks (`.reed`, HDR colors) are added and cannot be rendered outside Apple OSes without re-implementing Apple's secret brush shaders from `PKStrokePoint` splines (which never match pixel-for-pixel, especially with `.watercolor`, `.crayon`, and `PKStroke.mask`).

### Architectural limits that disqualify `PKCanvasView` for NotEnoughNotes

1. **Zero custom shader control:** Cannot tune ballpoint stabilization, fountain-pen nib curves, or ink dry-down inside `PKCanvasView`.
2. **Broken mixed-media Lasso (`PKLassoTool`):** `PKLassoTool` selects **only `PKStroke`s inside one `PKCanvasView`**—it cannot group-select handwriting + typed text boxes + images + PDF annotations or span page boundaries.
3. **No native audio-timestamp replay:** `PKStrokePoint.timeOffset` is relative to stroke start (`PKStroke` lacks a creation date), and `PKCanvasView` has no per-point opacity shader hook for Notability-style live lecture ink replay.
4. **Multi-page PDF memory walls:** Mounting one giant `PKCanvasView` or 20+ per-page `PKCanvasView`s causes Jetsam OOM crashes from Metal backing textures, forcing `UICollectionView` cell recycling over `CATiledLayer` PDF views—and pages above ~5,000–10,000 strokes or heavy bitmap-eraser masks still lag during zoom/save.
5. **Hybrid `PKCanvasView` + `WKWebView` z-order trap:** Placing `PKCanvasView` above `WKWebView` blocks DOM input/modals; placing it behind breaks z-ordering between PDF/image layers and floating toolbars.

### How Goodnotes and Notability actually build their ink

Neither **Goodnotes 6** nor **Notability** uses `PKCanvasView`:
- **Goodnotes** uses a **proprietary cross-platform vector + GPU tessellation engine** (Metal on Apple OSes; Vulkan/WebGL/WASM on Android, Windows, Web) ([Goodnotes Blog](https://www.goodnotes.com/blog)), storing compact vector paths in spatial R-trees for partial redraw, unified mixed-media lasso, and background OCR.
- **Notability** uses a **custom Apple-centric vector + Metal/CoreGraphics engine** binding stroke segments to audio timestamps, custom fountain/dashed shaders, shape snapping, and continuous vertical page seams.

---

## 4. Flutter and React Native Apple Pencil support

### Flutter (Flutter 3.x + Impeller on iPadOS)

- **120 Hz & basic stylus telemetry:** Flutter's **Impeller** engine ([Flutter Impeller Docs](https://docs.flutter.dev/perf/impeller)) compiles AOT Metal shaders ahead of time (eliminating Skia shader-compilation jank) and drives ProMotion iPads at **120 Hz** via `CADisplayLink`. Raw `Listener` widgets distinguish `PointerDeviceKind.stylus` vs `.invertedStylus` vs `.touch` (enabling app-level palm rejection), expose `pressure`, `tilt`, `orientation`, and fire `PointerHoverEvent` for M2+/Pencil Pro hover cursors.
- **Critical latency & fidelity gaps:**
  1. **Dropped `coalescedTouches` & `predictedTouches`:** Flutter's iOS embedder (`FlutterViewController`) forwards frame-aligned pointer packets to Dart's UI isolate, **dropping intermediate 240 Hz `UIEvent.coalescedTouches(for:)` points and omitting `UIEvent.predictedTouches(for:)`** ([flutter/flutter stylus issues](https://github.com/flutter/flutter/issues)). Fast cursive loops flatten into chords and trail the Pencil tip by ~16–25 ms ("rope-dragging" effect) unless you write custom Swift `UIResponder` / `EventChannel` bridges—code you **cannot compile or test on Windows**.
  2. **Missing Pencil Pro `rollAngle` & haptics:** Dart's `PointerEvent` has no `rollAngle` field for Apple Pencil Pro barrel roll and no `UICanvasFeedbackGenerator` binding.
  3. **Plugin ecosystem:** Community packages like [`apple_pencil_double_tap`](https://pub.dev/packages/apple_pencil_double_tap) wrap `UIPencilInteraction` (tap + iOS 17.5 squeeze), and [`pencil_kit`](https://pub.dev/packages/pencil_kit) embeds `PKCanvasView` via `UiKitView` (inheriting all `PKCanvasView` limits from §3 plus Flutter `PlatformView` thread-synchronization overhead during pinch-zoom).
  4. **Windows machine blocker:** Running Flutter Windows desktop tests requires Visual Studio / **MSVC C++ Build Tools + Windows SDK** (requires Admin UAC; confirmed absent in `platform.md` §3).

### React Native (New Architecture + `@shopify/react-native-skia`)

- **Stylus events & RNGH:** `react-native-gesture-handler` (`Gesture.Pan()` / `Gesture.Hover()`) exposes `event.pointerType === 'STYLUS'` and `event.stylusData` (`pressure`, `altitudeAngle`, `azimuthAngle`, `tiltX`, `tiltY`) ([RNGH Docs](https://docs.swmansion.com/react-native-gesture-handler/docs/gestures/pan-gesture)).
- **Critical latency & workflow gaps:**
  1. **No coalesced touches, predicted touches, or `rollAngle`:** Neither standard RN responder events nor RNGH `stylusData` unpacks 240 Hz `coalescedTouches`, `predictedTouches`, `touchesEstimatedPropertiesUpdated`, or Pencil Pro `rollAngle`.
  2. **Thread hop & GC stutter:** Even when bypassing React state by mutating an imperative `SkPath` inside a Reanimated UI-thread worklet (`@shopify/react-native-skia`, [RN Skia Docs](https://shopify.github.io/react-native-skia/)), lacking `predictedTouches` leaves ~20–35 ms of visible tip gap at fast writing speeds. Achieving native-grade ink in RN requires writing a custom C++/Obj-C++ JSI native view (`MTKView` or `SKCanvas`)—defeating RN's productivity and untestable on Windows.
  3. **Wrapper & CI friction:** Third-party PencilKit wrappers (`munim-pencilkit` / `react-native-pencil-kit`) are thinly maintained and hit §3's `PKCanvasView` walls. Worse, compiling RN's C++ Fabric + Hermes + Skia + CocoaPods on GitHub Actions `macos-latest` takes **15–28 minutes per run**, exhausting a private repo's free monthly macOS quota in **~8–10 builds**—and Expo Go cannot load custom native Pencil modules at all.

---

## 5. Phased delivery strategy from a Windows-only machine

To maximize **UI/UX polish, handwriting quality, and zero-data-loss reliability that we can actually verify every minute on this Windows 11 machine**, we must decouple **core product engineering** (100% locally testable web core) from **native hardware enhancement** (a thin, declarative ~350-LOC Swift shell compiled in 4 minutes on GitHub Actions):

```mermaid
flowchart LR
    subgraph Win["Windows 11 Local Loop (<2s HMR, $0, No Admin)"]
        Core["React + TS + Vite Core\nCustom Canvas/WebGL Ink + Yjs + OPFS"]
        Tests["Vitest + Playwright\nChromium & WebKit @ iPad Viewports"]
        Core --> Tests
    end

    subgraph TrackA["Track A: Permanent $0 PWA (Day 1 -> Always)"]
        Host["HTTPS Host / LAN mkcert"]
        PWA["iPad Home Screen Web App\n0 Expiry · Instant SW Updates · 60% Disk"]
        Host --> PWA
    end

    subgraph TrackB["Track B: Capacitor 8 Swift Shell (Task B15)"]
        GHA["GitHub Actions macOS-latest\nSPM Build (~4 min) -> Unsigned .ipa"]
        Side["SideStore + StosVPN ($0)\nor TestFlight/App Store ($99/yr later)"]
        Cap["Native iPad App\nSqueeze/Tap · Edge Deferral · OAuth Refresh · Haptics"]
        GHA --> Side --> Cap
    end

    Core --> Host
    Core --> GHA
    PWA <-->|"Shared Google Drive Sync\n(Zero Data Loss Switch)"| Cap
```

1. **Stage 1 — Local Windows Core + iPad PWA Dogfooding (Tasks `B0`–`B14`):**
   - Build the custom vector ink engine (`getCoalescedEvents()` + `getPredictedEvents()`, spatial R-tree, tiled background/PDF layers, mixed-media lasso, audio-synced stroke timestamps) and lavender UI in **TypeScript + React + Vite**.
   - Test every PR locally on Windows via Vitest + Playwright (`WebKit` + `Chromium` at iPad Pro 11"/13" portrait, landscape, and Split View widths), plus live physical-iPad testing over portable `mkcert` LAN HTTPS (`platform.md` §5).
   - Define a clean `PlatformBridge` TypeScript interface (`onPencilTap`, `onPencilSqueeze`, `triggerCanvasHaptic`, `oauthSignIn`, `oauthRefreshToken`, `flushOnBackground`) with graceful web implementations (e.g., on-screen quick-toggle pill + keyboard shortcuts when `UIPencilInteraction` is absent; GIS OAuth token client with non-intrusive 1-tap token renewal banner when native Keychain refresh is absent).
2. **Stage 2 — Thin Capacitor 8 Native Shell via GitHub Actions (`Task B15`, with user's OK for GH repo):**
   - Add `ios/` via Capacitor 8 SPM (`App.xcodeproj` + `NotEnoughNotesViewController.swift` + `PencilShellPlugin.swift`, ~350 LOC total). Keep zero business logic in Swift so Swift almost never needs edits after initial verification.
   - Compile `NotEnoughNotes-unsigned.ipa` on GitHub Actions `macos-latest` (~4 min/run; $0 unlimited if public repo, or ~45 builds/mo if private). Include a workflow input (`enable_private_120hz: true/false`) to benchmark the private `PreferPageRenderingUpdatesNear60FPSEnabled = false` toggle on the user's iPad Pro.
   - Install on the user's iPad via **SideStore + StosVPN** (automated background 7-day refresh on Wi-Fi), **keeping the Home Screen PWA installed alongside it** synced to the same Google Drive folder so notes are **100% accessible even if the sideloaded `.ipa` ever expires offline**.
3. **Stage 3 — Optional $99/yr Upgrade Path (Future, User's Choice Only):**
   - If the user ever chooses an Apple Developer membership, the *exact same* Capacitor 8 `App.xcodeproj` (with `SIDELOAD_PRIVATE_120HZ` off) signs cleanly for TestFlight / App Store distribution with 1-year profiles, no 3-app cap, iCloud/App Group capabilities, and zero architectural rewrite.

---

## Recommendations for NotEnoughNotes

1. **P0 — Choose Web Core (React + TypeScript + Vite) + Optional Capacitor 8 iOS Shell (`ADR-0001`):** Reject Swift-only, PencilKit, Flutter, and React Native. Build our own Goodnotes-style vector + spatial-indexed Canvas/WebGL2 ink engine in TypeScript (`ADR-0002`) so 100% of rendering, mixed-media lasso, PDF annotation, and audio-synced ink are testable on Windows.
2. **P0 — Keep PWA and Capacitor 100% Drive-compatible (`ADR-0004`):** Use the non-sensitive `https://www.googleapis.com/auth/drive.file` scope (avoids CASA verification fees while allowing visible user backups and PDFs). Abstract auth behind `AuthProvider`: GIS Token Model on PWA; `ASWebAuthenticationSession` + PKCE (`S256`) + iOS OAuth Client ID + Keychain `refresh_token` in Capacitor. Set the Google Cloud OAuth consent screen to **"In production"** so refresh tokens do not die every 7 days.
3. **P1 — Use Capacitor 8 with Swift Package Manager (`App.xcodeproj`), targeting iPadOS 18.4+ (`B15`):** Avoid CocoaPods entirely. Subclass `CAPBridgeViewController` to set `preferredScreenEdgesDeferringSystemGestures = .all`, disable `WKWebView` bounce/pinch/link-preview/inset-adjustment, and register `PencilShellPlugin` for `UIPencilInteraction` (double-tap + iOS 17.5+ squeeze/`hoverPose`), `UICanvasFeedbackGenerator` Pencil Pro haptics, Keychain, OAuth, and `UIApplication.beginBackgroundTask` (~30s close-flush).
4. **P1 — Design ink latency around 60 Hz presentation + 240 Hz coalesced/predicted input first (`B1`):** Do not assume 120 Hz `requestAnimationFrame` in PWA or App-Store `WKWebView` ([WebKit Bug 294338](https://bugs.webkit.org/show_bug.cgi?id=294338)). Render predicted points transiently (`getPredictedEvents()`) on a `<canvas desynchronized="true">` wet-ink layer to hide the 16.7 ms frame interval, and test the `#if SIDELOAD_PRIVATE_120HZ` `WKPreferences` flag as an optional personal-sideload enhancement in `B15`.
5. **P2 — Document SideStore + StosVPN + Shortcut Automation in `H1`:** Recommend SideStore + StosVPN (with a secondary/burner Apple ID) over Sideloadly if the user installs the Capacitor `.ipa` at $0, eliminating weekly Windows USB tethering while keeping the Home Screen PWA pinned as an instant fallback.

---

## Open questions

1. **GitHub repository visibility (`B15`):** When we reach `B15`, would the user prefer a **public** GitHub repo (unlimited $0 `macos-latest` CI minutes) or a **private** repo (~193 free `macos-latest` minutes/month, ~40 Capacitor builds/month)?
2. **User's iPad & Apple Pencil hardware model:** Which exact iPad model (60 Hz Air/base vs 120 Hz ProMotion M2/M4/M5 Pro) and Apple Pencil generation (1st gen, USB-C, 2nd gen double-tap, or **Pencil Pro** squeeze/barrel-roll/haptics) does the user own? (Determines whether `B15` native Capacitor shell is high-value immediately or optional polish.)
3. **Private 120 Hz `WKPreferences` flag on iPadOS 27.2 (`B15`/`Q1`):** Does calling `_setEnabled:false` on `PreferPageRenderingUpdatesNear60FPSEnabled` inside `CAPBridgeViewController` still unlock 120 Hz `requestAnimationFrame` on physical iPadOS 27.2 ProMotion hardware, or did WebKit lock standalone/embedded CA commits elsewhere?
4. **Google Drive scope choice (`ADR-0004`, cross-check with `R5`):** Confirm `drive.file` (user-visible `NotEnoughNotes/` folder, non-sensitive scope, easy user inspection/recovery) vs `drive.appdata` (hidden app folder) so our iOS OAuth Client ID and PWA GIS client request identical scopes.
