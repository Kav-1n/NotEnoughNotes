# Known issues and limitations

Open bugs and platform limitations. Workers may append entries under **Open** (one line each, with task ID);
the coordinator moves them to **Resolved**.

## Open
- (B0) Playwright WebKit on Windows aborts offline `page.reload()` before service-worker interception, so the offline
  reload E2E runs on Chromium only; WebKit asserts SW registration + precache. Re-check on a real iPad (B14, H1).
- (B0) Informational `npm audit` reports 4 moderate dev-only advisories (`glob`/`minimatch` inside
  `workbox-build@7.4.1`, pinned by ADR-0005 §1). The production gate (`--omit=dev`, high) reports 0. Re-check at S1.
- (B3) Auto-Fill Closed Shapes is not built: codec v1 has no fill field (ADR-0003 §3). Needs a codec amendment first.
- (B3) Pencil tool (codec tool 5) is deferred: B1a has no pencil model. Follow-up: B1a pencil model, then B3x.
- (B3s) WebKit `ClipboardItem` PNG write inside a user gesture is unverified on iPadOS; B3s records the result, Q1
  confirms on a real iPad (unverified).
- (B4) Page rotation (`page.rotate90`) is not in v1: PRD `PAGE-2` does not ask for it and rotating every stroke,
  item and PDF background is a risky bulk rewrite (B4 ruling N7). Backlog; V1 removes the Rotate rows from
  `05-pages-templates.md`.
- (B4) Custom picker templates are device-local in v1 (device key `pages.customTemplates`, pinned from blob GC
  through `blobPins`); pages that use one still carry its blob to other devices as a notebook asset (N5).
- (B5) A text style field written by a newer client is kept but not adjusted when B5 rewrites the style (for
  example `size` on a uniform scale), because writes spread the raw stored object (D3; B5 ruling T16).
- (B2) A page doc of a purged notebook whose `nb:` doc never reached this device stays stored: hidden, not lost,
  because the purge sweep skips tombstones with no stored `nb:` doc (B2-fix ruling 3). Q3 decides if Repair clears it.
- (U1) The `pickFiles` cancel path (`<input type="file">` `cancel` event, `focus` fallback) is unverified on real
  iPadOS Safari and the installed PWA (H1).
- (U1) WebKit support for the `prefers-reduced-transparency: reduce` media query is unverified on iPadOS; the in-app
  `[data-reduce-transparency]` path is covered by E2E (H1).
- (U1) `visualViewport` `height`/`offsetTop` during on-screen keyboard and Scribble transitions is unverified (H1).
- (U1) Real Pencil hover (`buttons === 0`), barrel roll (`twist`) and palm-touch timing are unverified on hardware
  (H1, Q1).
- (U1) WebKit `click` `pointerType`/`detail` (review fix F6) is unverified on real iPadOS Safari and the PWA (H1).
- (U1) The real `inert` focus fix-up and the Settings invoker focus return are covered in jsdom and Chromium only;
  B13 adds the WebKit E2E.
- (B2w) Device settings remove the row when the user selects the current default. That choice follows any later default change (V1).
- (B2w) Explicit exports and exports from the current route can include trashed notebooks. The last-opened fallback skips them (V1).

## Platform constraints to track (from early research; verify in Phase 1)
- No Mac/Xcode on the dev machine: native iOS builds can only be produced on cloud macOS CI (needs user OK).
- Web apps cannot block iPadOS system gestures (screen edges, 4/5-finger multitasking, Pencil corner swipes).
- Apple Pencil double-tap / squeeze are not exposed to web content (native shell needed).

## Resolved
- (none)
