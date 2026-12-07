# `src/harness/`

- **Purpose:** E2E-only engine test harness mounted by `harness.html`. Built exclusively in `--mode e2e` (`dist-e2e/`) and verified absent from production `dist/` by `scripts/check-dist.ts`. Excluded from unit test coverage.
- **May import (`src/`):** everything in `src/` **except `app`**.
- **Allowed npm packages:** `react`, `react-dom`, and feature packages hosted by the harness.
- **Owning tasks:** B0 (pointer capture surface & `window.__nen` recorder), extended by B1b (engine, trace replay, snapshots and pixel probes).

`harness.html` opens a one-page notebook in its own IndexedDB database. Use
`harness.html?pages=100` to exercise the page window on a separate 100-page
notebook. In the browser, `window.__nen.harness` exposes `trace.start()`,
`trace.stop()`, `trace.replay(trace, paced?)`, `diagnostics()`,
`snapshot(topic)`, `strokeIds()` and `probe(clientX, clientY)`.
