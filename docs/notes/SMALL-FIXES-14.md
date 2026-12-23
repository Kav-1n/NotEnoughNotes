# SMALL-FIXES-14: image "not loaded" message, one clear button in search fields

Branch `Kav-1n/small-fixes-14` from `422dc732` (T14l with its re-check). Worker: Claude Sonnet 5.6, 2026-12-23 UTC.

## 1. Image code that does not load (T14l re-check R3)

- A failed ingest chunk now shows `state.importNotLoaded`: `Couldn't import "{filename}" — part of the app didn't
  load. Try again, or reload NotEnoughNotes.` (`en.ts`, mirrored in `docs/design/ia.md` §8).
- New optional `ImagesDeps.onImportNotLoaded`, wired in `installs.ts`. A damaged file still gets `state.importError`.
- Tests: `integration.test.ts` (picker, paste, drop) and `e2e/t14-lazy.spec.ts`, which answers the chunk with 404.

## 2. Close Find or Convert while loading (T14l re-check R2)

Test only; the code was already right. `findLazy.test.ts` (shortcut and Library reveal) and `convertLazy.test.ts`.
With the `destroyed` checks removed, all 3 new tests fail.

## 3. Two clear buttons in search fields

- Chromium and WebKit both drew their own button. `Forms.module.css` hides it for every `SearchField` (Library,
  gallery, Find bar, shortcut filter, licences); no other search input exists in `src`.
- WebKit needs `display: none`: with `appearance: none` alone it still drew the button.
- The licences-only rule in `Settings.module.css` is removed as redundant.
- `e2e/search-field.spec.ts` clicks where the native button sits and checks the text stays (the pseudo-element cannot
  be queried). It covers Library, Find bar and shortcut filter, plus Escape, focus and the accessible name in Library.

## Checks

- Before (product files from `422dc732`, new tests): 6 of 6 failed, `chromium-landscape` and `webkit-landscape`.
- `npm run build` and `check:bundle`: PASS (initial 195.6 KB of 200, editor 230.9 KB of 250, precache 10.14 MB of 12).
- `t14-lazy`, `t12b-fields` and `search-field` on `chromium-landscape`, `webkit-landscape`, `webkit-portrait`: 29
  passed, 8 skipped, 2 failed. Both failures were the new test pressing Ctrl+/ in WebKit, which the app treats as an
  Apple platform. After that test-only fix, `search-field` passed 6 of 6.
- `b13/settings.spec.ts -g licences`, both landscape projects: 2 passed.
- Search field screenshots, light and dark, both engines: one button. Not committed.
- Typecheck, ESLint on changed files, `format:check`, all pass; Vitest on images, search, recognition, ui, settings, editor and library: 127 files, 1,187 tests passed.

## Not checked

- No real iPad or VoiceOver run. The input type and `aria-label` are unchanged.
- WebKit screenshots and tests are Playwright's Linux build, not Safari.
