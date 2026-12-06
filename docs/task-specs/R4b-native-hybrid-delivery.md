# R4b — Native and hybrid iPad delivery from a Windows-only machine

Read `docs/task-specs/_research-common.md` first; it applies in full. Constraints: Windows 11, **no Mac**, no admin
rights, $0 budget (no $99/yr Apple Developer Program unless the user later chooses it). The GitHub CLI on this machine
is authenticated (so GitHub Actions is possible with the user's OK); research only — create nothing.

Reuse, don't redo: `C:\Users\kav1n\orca\workspaces\fitnessAppAttempt\specs-s1\docs\research\platform.md` §1 (read-only)
already covers signing limits, free CI tiers and sideloading for iPhone as of today. Cite it; verify and extend only
what differs for iPad or for this app.

**Deliverable:** `docs/research/native-hybrid-delivery.md` · **Note:** `docs/notes/R4b.md`

## Sections
1. **Options compared for an iPad handwriting app:** (a) Swift/SwiftUI + PencilKit, (b) Swift + custom Metal ink,
   (c) Capacitor (web core in WKWebView) + Swift plugins, (d) Flutter, (e) React Native (+ Skia or PencilKit
   wrapper), (f) PWA only. Score each on: Pencil latency and features (double-tap, squeeze, hover, barrel roll, palm
   rejection), CI build from Windows (GitHub Actions macOS minutes for private vs public repos in late 2026, Codemagic
   free tier, typical build times), **testability on Windows** (unit, UI, visual), deployment to the user's own iPad
   for $0 (sideloading limits: 7-day expiry, 3-app cap, AltStore/SideStore/Sideloadly status in late 2026), update
   story, Google Drive OAuth (native iOS client + PKCE + refresh tokens), background sync, file system access,
   maintainability, licences.
2. **Capacitor specifics:** current major version and iOS minimum; Swift plugin authoring; WKWebView settings that
   matter for ink (120 Hz rendering — any public or private preference, bounce/zoom, link previews, content insets);
   bridging `UIPencilInteraction` (tap and squeeze, iOS 17.5+), hover, `preferredScreenEdgesDeferringSystemGestures`,
   haptics, Keychain, `ASWebAuthenticationSession` for Google OAuth, `BGTaskScheduler`; building an unsigned `.ipa` on
   GitHub Actions; resulting app size.
3. **PencilKit capabilities and limits:** tools (incl. iOS 17/18 additions, PKToolPicker custom items), access to stroke
   data, custom rendering limits, lasso, eraser modes, performance with large drawings; how Goodnotes/Notability
   build their ink (custom engines?).
4. **Flutter and React Native Pencil support:** stylus events, pressure/tilt, coalesced/predicted touches, 120 Hz,
   known latency issues, Pencil interaction plugins.
5. **Recommendation** with a phased plan that maximizes quality we can actually test from this machine.
