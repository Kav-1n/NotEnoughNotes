# SMALL-FIXES-14 review

- **Range:** `422dc732..8457b67a`. Branch `Kav-1n/small-fixes-14-review`.
- **Reviewer:** Claude Sonnet 5.6 (Orca worker), who wrote none of the range. **Date:** 2026-12-23 UTC.
- **Verdict: PASS WITH NITS** (0 blocker, 0 major, 0 minor, 2 nit). No product code or test changed here.

## Findings

- **N1 (nit).** `e2e/search-field.spec.ts:49`: the spec covers the Library, Find bar and shortcut filter fields, not the
  licences field, whose own CSS rule was removed. A temporary probe found one clear button there.
- **N2 (nit).** `src/features/images/integration.test.ts:425`: the damaged-file test does not assert that
  `onImportNotLoaded` stays silent. The code is right: that call is reachable only when the ingest chunk is `null`, and
  `onImportError` only from inside the loaded chunk.

## Image message

- Picker, paste and drop all go through `insertFiles` (`src/features/images/extension.ts:345`). A failed chunk returns
  before any blob, asset or item is written, so nothing is half inserted, and the source file or clipboard is untouched.
- The string matches its neighbours, names the file and says what to do. A read-only or closed page stays silent.
- WebKit, production e2e build, offline with the chunk not yet loaded: the new message, no image. Back online, the same
  pick inserted the image, so "Try again" works there.
- Chromium: the chunk had already loaded before the probe went offline, so the image was inserted offline. I did not
  repeat a failed-then-retried load in Chromium.

## Clear button

- With `Forms.module.css` and `Settings.module.css` from `422dc732`, `search-field.spec.ts` failed 6 of 6
  (`chromium-landscape`, `webkit-landscape`, `webkit-portrait`); at the head it passed 6 of 6.
- `SearchField` is the only `type="search"` input in `src`; its users are Library, gallery, Find bar, shortcut filter and
  licences. The gallery was not driven in a browser.
- The removed licences rule set only `appearance: none` on an input that also has `.fieldInput`; the new rule sets the
  same and `display: none`.
- Licences clear button: 44 x 44 px in Chromium and WebKit. The input type and `aria-label` are unchanged. No VoiceOver
  or real-device run.

## Not caused by this range (no finding)

- Escape in the licences search field empties it but focus does not stay there. `src/app/settings/SettingsScreen.tsx:108`
  also treats Escape as Done. Seen at the head; not run on the base, and the range changes no script on that path.
- `src/features/images/ingest.ts:219`: any other failure while storing an image (for example full storage) still says the
  file "appears damaged or unsupported".

## Checks

- `format:check`, `typecheck`, `lint`: pass.
- Vitest (`--maxWorkers=2`) on images, search, recognition, editor, ui and catalogue guards: 105 files, 1,058 passed.
- Temporary reverts, undone: old `extension.ts` fails 3 tests in `integration.test.ts`; removing the post-load
  `destroyed` checks fails the 3 new Find and Convert tests.
- `heavy.sh`: `build` and `check:bundle` pass (initial 195.6 KB of 200, editor 230.9 KB of 250, precache 10.14 MB of 12).
  `search-field` and `t14-lazy` on the three projects above: all passed, 2 skipped. `b13/settings -g licences`: 3 passed.
- Temporary probe spec (not committed): the licences checks passed. The offline test failed as written both times it
  ran (first an invalid test image and selector, then a pick after a page reload that never opened the file chooser), so
  the damaged-file message was not checked in a browser; unit tests cover it.
