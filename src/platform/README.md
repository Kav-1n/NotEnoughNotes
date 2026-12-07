# `src/platform/`

- **Purpose:** `PlatformBridge` (web and optional Capacitor implementations), feature detection, Screen Wake Lock, `navigator.storage.persist`, file pickers, Web Share, and haptics (ADR-0001, ADR-0006). No React.
- **May import (`src/`):** `lib` (`lib/pure`).
- **Allowed npm packages:** `@capacitor/*` only inside `src/platform/capacitor/` (dynamically imported, Stage B / B15).
- **Owning tasks:** B14, B15.
