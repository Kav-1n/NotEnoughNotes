# `src/platform/`

- **Purpose:** The single seam between the application core and platform/native capabilities (ADR-0006 §8, PRD APP-2).
- **Exports:**
  - `types.ts`: `Unsubscribe`, `PencilEvent`, `PencilSqueezeEvent`, `PlatformCaps`, `PlatformBridge`.
  - `web.ts`: `createWebBridge(win?)` — web/PWA implementation. Optional native members (`nativeAuth`, `nativeHttp`) remain absent rather than stubbed.
  - `index.ts`: `createPlatformBridge()` — async factory returning the web bridge until B15 adds the dynamic `./capacitor` branch.
  - `testing.ts`: `createFakeBridge()` for unit/integration tests and `wrapBridgeForE2e()` for `window.__nen.bridge` in E2E builds only.
- **Import boundaries:** May import `src/lib` only. No React, no DOM UI, no `@capacitor/*` outside `src/platform/capacitor/` (owned by B15).
- **Owning tasks:** U1 (web bridge, types, FakeBridge, E2E wrapper), B15 (`src/platform/capacitor/`).
