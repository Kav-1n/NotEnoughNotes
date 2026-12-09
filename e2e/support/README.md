# `e2e/support/` — Shared Playwright Fixtures & Input Helpers

Every spec in `e2e/**/*.spec.ts` **must** import `test` and `expect` from `./support/test.ts` (never from `@playwright/test`; enforced by ESLint).

## Modules

- **`test.ts`** — Exports `test`, `expect`, `waitForAppReady(page)`, and Playwright types (`Page`, `Locator`, `TestInfo`). Installs an automatic `autoErrorMonitor` fixture that fails the test on any unexpected `console.error`, uncaught `pageerror`, or DOM `securitypolicyviolation`. Tests testing deliberate errors/CSP blocks declare them through the `errorGuard` fixture (`errorGuard.allowCspViolation(expectedDirectiveOrMessage)`, `errorGuard.allowConsoleError(matcher)`, `errorGuard.allowPageError(matcher)`).
- **`axe.ts`** — `expectNoAxeViolations(page, options?)` runs `@axe-core/playwright` with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`, and `best-practice`. Any violation of any impact fails the test.
- **`media.ts`** — `setColorScheme(page, 'light' | 'dark')` and `setReducedMotion(page, 'reduce' | 'no-preference')`.
- **`pen.ts`** — `drawPenStroke(page, target, points, { mode })`:
  - `mode: 'synthetic'` (default, all browsers): dispatches constructed `PointerEvent`s (`pointerType: 'pen'`) with `pressure`, `tiltX`/`tiltY`, `altitudeAngle`/`azimuthAngle`, `twist`, `width`/`height`, and `coalescedEvents`/`predictedEvents` where `PointerEventInit` supports them.
  - `mode: 'trusted'` (Chromium only): dispatches real browser pen events through CDP `Input.dispatchMouseEvent` (`pointerType: 'pen'`, `isTrusted: true`).
- **`fingers.ts`** — Multi-touch synthetic gestures (`pointerType: 'touch'`, 1–4 simultaneous contacts): `fingerTap`, `fingerHold`, `fingerDrag`, `fingerPinch`, and `palmContact` (`96×104.2 px` palm contact for palm-rejection tests).
- **`shot.ts`** — `shot(page, testInfo, name)` writes `.shots/<NEN_TASK>/<project>-<name>.png` when `SHOTS=1` is set (default `NEN_TASK=B0`).
- **`settle.ts`** — `waitForAnimations(page, timeoutMs?)` waits until no finite CSS animation/transition is running (call before axe or geometry checks; infinite animations are ignored). `waitForEditorReady(page, timeoutMs?)` waits for the `__nen.editor` hooks after `page.reload()` / `page.goto()` before polling stroke count or zoom.
- **`pdf.ts`** — B7 PDF helpers: fixtures in `e2e/fixtures/pdf/` (`pdfFixture`, `pdfFixtureBytes`, `LOCKED_PASSWORD`), Library import (`openLibrary`, `importPdfFromLibrary`, `waitForImportedEditor`), the first-paint clock (`armFirstPaintClock`, `firstPaintMs`), base-tile pixel probes (`darkPixelBox`, `baseRgbaAt`, `baseRow`, `pageClientBox`, `ptToClient`), `notebookSummaries`, `nen-derived` hints (`listenDerived`, `derivedPdfTextPages`), a Web Share stub (`stubWebShare`, `sharedFileNames`) and exported-PDF readers (`inspectPdf` with pdf.js and pdf-lib, `pageContentText`).
