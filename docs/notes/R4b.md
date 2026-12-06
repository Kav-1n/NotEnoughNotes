# Hand-off Note — R4b (Native & Hybrid iPad Delivery)

- **Outcome:** Wrote `docs/research/native-hybrid-delivery.md` scoring 6 iPad options from Windows 11 ($0, no Mac/Admin), covering Capacitor 8 (SPM), `WKWebView` ink tuning, PencilKit (through iPadOS 27.2 `.reed` & HDR ink), Flutter/RN stylus gaps, and a phased PWA + Capacitor plan.
- **Files changed:** `docs/research/native-hybrid-delivery.md`, `docs/notes/R4b.md`.
- **Verification:** Verified against `fitnessAppAttempt` `platform.md` §1, Apple UIKit/PencilKit docs, WebKit Bugzilla (#173434/#294338), Capacitor 8 docs, and late-2026 GitHub Actions/Codemagic/SideStore specs.
- **Recommendation:** Ship a React/TS/Vite custom vector-ink PWA ($0, zero expiry, 100% Windows-testable) + optional ~350-LOC Capacitor 8 SPM shell (`B15`) for Pencil tap/squeeze, barrel haptics, edge deferral, and Keychain PKCE Google OAuth refresh tokens.
- **Confidence & gaps:** High confidence. Physical iPadOS 27.2 test needed in `B15` to confirm whether private `WKPreferences` `PreferPageRenderingUpdatesNear60FPSEnabled=false` unlocks 120 Hz in `WKWebView`.
