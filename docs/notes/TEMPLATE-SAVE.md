# TEMPLATE-SAVE: a storage failure while saving a picture as a page template

## Cause
Branched from `5a2b215b`. Two writes can fail, and neither showed anything:

- The picture: `importImageTemplate` rejected and `PaperTemplateSheet.tsx` did not catch it.
- The picker list: the device settings store swallows a failed write and keeps the value in memory, so the template
  was listed until reload and then gone.

## Change
- The paper sheet catches a failed import and shows `state.importNotSaved` (the message from `b54c3f6b`) in its
  existing error banner.
- `DeviceSettingsStore.set` takes `{ strict: true }`, which also rejects after reporting the failed write. Other
  callers behave as before.
- `importImageTemplate` uses it, and takes the record out of the list again before rejecting.
- An unreadable picture gives the same message as before (`pages.customTemplateInvalidType`). That message is
  "Choose a PNG, JPEG, WebP, GIF, or HEIC image."; it does not use the word "damaged".

No new strings, layout or styles.

## Checks
- The new tests (`PaperTemplateSheet.notSaved.test.tsx`, and a strict-write case in `device.test.ts`): 3 fail with
  the old source and pass with the change. The unreadable-picture test passes with both.
- `format:check`, `typecheck`, `lint`: pass. All unit tests: 5,925 passed, 2 expected failures, 3 skipped.
- `build`, `check:bundle` (library entry 195.9 of 200 KB, editor 232.6 of 250 KB), `check:deps`: pass.
- `b4-pages` (with the new browser test), `b6-images`, `b7-pdf`, `hf7-add-page-card`, `s1-security` on their projects:
  204 passed, 35 skipped, 1 failed. The failure was `[SEC-2] search results and a .nenbackup round trip` on
  `webkit-portrait`, with an unexpected "Failed to load resource" console error. That test then passed 5 of 5 runs.
  Its path does not use the changed code; the cause of the error was not found.
- `v1-visual-baselines`, PaperTemplateSheet cases: 1 passed, 1 skipped.
- The new browser test was not run against the old source.

## Unproven, and left open
- Not tried on an iPad or with a real full or broken disk: the failures are forced.
- The list-write failure is tested in unit tests only.
- A full disk is retried by the local store without end (`src/storage/localStore.ts`). The paper sheet shows nothing
  while the import waits, but the app's "iPad storage is full" sheet opens over it (`storage.full`,
  `src/app/services/statusFeeds.ts`). Not changed.
- A PDF imported as a template ignored a failed write of the picker list. Fixed later, in SETTING-ORDER.
