# Rulings B14 — hand-off note

Task `task_d38bcfa93d52` (2026-12-07): apply the coordinator's 14 B14 rulings (`R1`–`R14`) to `docs/task-specs/B14.md`
and write `docs/task-specs/reviews/B14-review.md`. Docs only; no code, no commits (shared worktree).

## Outcome
- **B14.md:** rulings 1–14 applied:
  - **R1 (`generateSW`):** Kept `generateSW` (`registerType: 'prompt'`, `injectRegister: false`, `skipWaiting: false`,
    `clientsClaim: false`, `cleanupOutdatedCaches: true`); all lazy chunks precached (`≤ 12 MB` raw); `models/`,
    `ort/`, `harness*`, and `_headers` excluded from precache; note explains any `navigateFallbackDenylist` addition.
  - **R2 & R3 (Single CSP source & generated `dist/_headers`):** `scripts/csp.ts` exports `GOOGLE_CONNECT_ORIGINS` and
    builds `connect-src` from it (unit-tested byte-identical `CSP_POLICY`), plus `HTTP_CSP_DIRECTIVES`,
    `HTTP_CSP_POLICY`, `HTTP_SECURITY_HEADERS`, and `formatHeadersFile()`. Removed `public/_headers`; a build plugin in
    B14's `vite.config.ts` block emits `dist/_headers`, verified by `check:dist`. B11w tests `DRIVE_ORIGINS`/auth
    origins against `GOOGLE_CONNECT_ORIGINS`.
  - **R4 (`services.idle`):** `createIdleGate({ scheduler, docStore, win? })` is created once as `services.idle` in
    `compose.ts` right after step 2 (`AppServices` `idle` owner block), with `createTestIdleGate()` in
    `src/test/idle.ts` wired into `TestServices` so B2w's mutual-assignability test stays green. B11w, B13, and
    B5/B7/B8 all use `services.idle` (ADR-0004 §13.1's "no changes waiting to upload" noted as B11w's own extra check).
  - **R5 & R6 (Boot order, reload abort, update cadence):** Boot step 6 (`main.tsx`) runs before `compose()`, buffering
    early `registerSW` events in `pwaStatus`; step 7's `compose.ts` seam binds the update controller; `main.tsx` always
    passes `onNeedReload` (initiator reloads after flush; sibling tabs flush and set `anotherTab`). `applyUpdate()` and
    B14's `anotherTab` Reload abort if `docStore.flush()` rejects or does not resolve within 2 s, leaving `Update
    ready` and `Can't save` + Export reachable. `SW_UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000` (1 h) documented as
    B14's provisional cadence.
  - **R7 & R11 (E2E timing & waiting-SW seam):** Removed hard 1,500 ms / 3,000 ms CI failure assertion on Chromium
    offline reload (asserts `__nen.ready` and records elapsed ms). Added the choice of a real routed waiting SW or an
    e2e-only `window.__nen.pwa` hook (`declare global` in B14's own file, verified absent from `dist/`) plus one
    Chromium test of the real `SKIP_WAITING` → `controlling` path.
  - **R8 & R9 (`PlatformBridge` & `InstallCoachMark`):** Dropped `onDisplayModeChange`, `emitDisplayMode`, and
    `promptInstall` from `PlatformBridge`; `caps.standalone` is computed once at bridge creation from `matchMedia` or
    `navigator.standalone === true`. `InstallCoachMark` uses `ia.md` §8 keys (catalog `onboarding.installTitle` wins
    over `10-onboarding.md` §4; mismatch noted for V1), appears only when idle without flickering away on later
    contact, and is mounted by B13 (not B14).
  - **R10 (Pre-JS splash test):** Added the `scripts/` test asserting inline splash colours and brand copy in
    `index.html` equal `THEME_COLORS` and `BRAND_META` in `src/design/tokens.ts`, and noted that pre-JS splash follows
    `prefers-color-scheme` before bundle execution.
  - **R12, R13 & R14 (Citations, strings, formatting):** Replaced all `b0-scaffold` and line-number citations with
    feature-branch file and block/function/section names; removed all `(coordinator: confirm)` marks; ensured blank
    lines before every heading and ≤ 120 characters per line; added `## Coordinator rulings (2026-12-07)`.
- **B14-review.md:** Created `docs/task-specs/reviews/B14-review.md` (`claude-sonnet-5-5` (high) reviewing
  `gemini-4-hydrogen` (high) in `..\b14-pwa-shell`, branch `Kav1n/b14-pwa-shell`, E2E port `5875`) with all 12 probes.

## Open issues / follow-ups
- None blocking B14 dispatch. V1 will reconcile the `onboarding.installTitle` wording difference between `ia.md` §8
  (`"Keep NotEnoughNotes on your Home Screen"`) and `10-onboarding.md` §4 (`"Add NotEnoughNotes to your Home Screen"`).
