# B6-fix — coordinator rulings on the B6 review (2026-12-08)

Review: `docs/notes/B6-review.md` (`d98615b` on `Kav-1n/b6-review`), by gemini-4-carbon, of the code at `704a854`.
Verdict FIX NEEDED: 2 blockers (issues 1 and 2), 7 majors (3 to 9), 4 minors (10 to 13) and 3 nits (14 to 16). The
coordinator accepts every issue, with the rulings below. Aim to make this the only round: after the re-check,
findings below major go to `docs/KNOWN_ISSUES.md`.

The fixer is claude-sonnet-5-5, the B6 builder, in its worktree on `Kav-1n/b6-images` (port 5888);
gemini-4-carbon re-checks. Paths: B6's allowed paths (`docs/task-specs/B6.md`) plus two named exceptions:
`src/engine/selection/clipboardActions.ts` (ruling 9, the `boxItemId` lookup only, and its test) and the string
catalogue move under "Merge first".

## Merge first

1. Cancel ticket 128: kill your waiting `ci-slot.sh` process (pid 994026 at 12:47 UTC). It would fail at stage 5
   (coverage) and tests the old code.
2. Merge, in this order, keeping both sides of every region block: `Kav-1n/b6-review` (the review note),
   `Kav1n/feat-notenoughnotes-ipad-app` (docs only since your base), then `a8536a2`, the head of merge train 2
   without B4 (P1 `fcc5788`, B3-fix3 and the 60-minute E2E `globalTimeout` `01f0d6e`, which replaces your
   cherry-pick). Merge that commit, not the `Kav1n/train-2` branch.
3. P1 split the strings: editor-only keys live in the editor catalogue (`src/ui/strings/editor.ts`), and
   `scripts/catalogue-guards.test.ts` checks it. Move B6's keys to where P1's rules place them, each with its
   `// src:` line; that file is allowed for B6's keys only. The guards and `src/ui/strings/strings.test.ts` pass.

## Rulings

1. **Issue 1 blocker, `__nen` in `dist/`.** Load `./e2e` only under `import.meta.env.MODE === 'e2e'` through a
   dynamic import, as `EditorScreen.tsx` does, with the effect's cleanup disposing the hooks. `check:dist` passes.
2. **Issue 2 blocker, coverage.** `src/features/images/**` meets 75% lines and 65% branches on its own in the CI
   coverage stage. Write the tests `B6.md` requires ("Tests" and the 2026-12-08 amendment): `createBrowserCodec`
   (the `TypeError` retry and the `decode()` fallback), `registerPasteSource` with `besideItemId`, capture-phase
   `drop` on `.viewport` and on `[data-item-id]`, `createImageKind` (`render`, `exportPart`, `prepareClone`,
   `onTap`), `renderPageToCanvas` drawing the image below ink, `CropOverlay` (keyboard, steppers, `pointercancel`,
   palm), the z-order actions, `runtime.ts`, `state.ts` and `index.ts`. No test may exist only to touch lines:
   each asserts behaviour.
3. **Issue 3 major, missing blobs stay "Downloading" forever.** When `requestBlob` resolves and the entry is still
   missing, load the blob again and fire `onChange`. When it rejects with `BlobUnavailableError`, keep its `reason`
   and `device` on the entry (cleared by `retryMissing()`), fire `onChange`, and show `blob.notUploadedYet` with
   the device for `notUploadedYet`, and `blob.availableOnline` for `offline` and `signedOut`. Use
   `navigator.onLine !== false`. Drop the invented `deviceNameFor`. Unit tests with stubs for the resolve case and
   each reason.
4. **Issue 4 major, `prepareClone`.** Never lower a registered asset's `bytes`: in the same notebook leave an
   existing entry alone; across notebooks carry the source notebook's entry when the blob is not local (through
   `docStore` or `model`, which also settles nit 15). Forward `unknownFields` as `extra`. Omit `z`, so the clone
   lands on top in creation order. Unit tests for the three cases of probe P7.
5. **Issue 5 major, z-order across kinds.** Pass only `kind === 'image'` items to `planZMove` in `zMove` and
   `canMove`. Unit test with the mixed page of probe P16: Bring forward moves the image above the next image, and
   is disabled on the top image.
6. **Issue 6 major, crop mask under reduced transparency.** The outside of the crop dims at 45% (`B6.md`
   Deliverable 6) and stays translucent under `prefers-reduced-transparency` and `[data-reduce-transparency]`:
   reduced transparency removes blur from glass chrome; it must not hide the image. Build the dim from existing
   tokens (for example `color-mix()`); add no token. Give the crop bar the glass, reduced-transparency and
   high-contrast treatment `SelectionActionBar.module.css` uses, including `-webkit-backdrop-filter`. E2E: the
   mask's computed alpha is below 1 under both reduced-transparency forms, in light and dark.
7. **Issue 7 major, crop bar placement and two sets of chrome.**
   - Measure the crop bar with a `ResizeObserver` (width and height), so wrapping and window resizes re-place it;
     it stays inside the viewport and its 20 pt edge band at every width down to 320 pt, above or below the image.
   - While crop mode is active, no selection chrome shows: no `SelectionActionBar`, no scale dots, no rotate stem.
     Preferred: suspend the image's selection through `ctx.selection` on entry and restore it on Done or Cancel,
     with no edit in B3s's files. If crop mode depends on the selection so this cannot work, ask the coordinator
     before editing any file outside B6's paths.
   - E2E: a resize from 1024 to 320 pt keeps the bar inside the viewport, and only one `role="toolbar"` shows
     while cropping.
8. **Issue 8 major, crop keyboard and palm.**
   - `Enter` on a focused handle commits. `Escape` and `Enter` do nothing when `event.defaultPrevented` is set or
     an `OverlayHost` entry is open (`getOverlayStack().length > 0`).
   - The crop bar has roving arrow-key focus, as `SelectionActionBar` does.
   - Only the primary button starts a drag. Touches that `isTouchBlockedByPalmGuard` (`src/ui/a11y/palmGuard.ts`)
     blocks, and palm-sized contacts (at or above the engine's palm `contactSizePt`, read through the engine's
     public API, not copied), are ignored on the backdrop and on the handles.
   - An outside tap commits on a clean `pointerup`, not on `pointerdown`. A touch drag that grows to palm size or
     meets an arriving Pencil rolls back through `controller.rollbackDrag` (`E3`).
   - Component tests for each point (they count toward ruling 2).
9. **Issue 9 major, missing E2E, note tables and the paste seam.**
   - Fix `boxItemId` in `src/engine/selection/clipboardActions.ts` (named exception, one lookup): find the
     `[data-item-id]` element inside `.text-layer` from the event target. Check it against the real DOM in the E2E
     below and adjust the existing B3s test if one covers it.
   - Add the `[IMG-1]` and `[IMG-2]` E2E cases `B6.md` requires: `⌘V` paste and drag-and-drop onto a focused B5
     text box (the image lands beside the box, the text stays in the box, no inline `<img>`); menu Paste with a
     fresh internal copy (0 `clipboard.read` calls) and with a system image; context-menu Insert image at the
     pressed point; proportional corner scale against free edge resize, rotate, ink and highlighter above the
     image, and dark paper that does not invert it; an orientation-6 photo above 4096 px.
   - Complete `docs/notes/B6.md`: the feature, unit, E2E and screenshot table for `IMG-1` and `IMG-2`, the Chromium
     and WebKit `I3` results with the 8000 × 6000 JPEG time and memory, the Done checklist of
     `_feature-common.md`, and the follow-ups for whichever of B4 and B7 merges second (the Library cover hold and
     the image and crop PDF export E2E).
10. **Issue 10 minor.** Size the preview canvas by `devicePixelRatio` (at most 4096 px a side) and zero its size on
    unmount.
11. **Issue 11 minor.** `direction: ltr` on `.stage`, and `var(--size-touch-min)` for the handle size.
12. **Issue 12 minor.** Invalidate the background only of mounted pages that hold an image with that blob.
13. **Issue 13 minor.** Read `Orientation` as a `LONG` when its TIFF type is 4, with a unit test in both byte
    orders.
14. **Nit 14.** `minus` and `plus` icons on the crop steppers.
15. **Nit 15.** Use `docStore` or `model` for ruling 4; anything still unused keeps a one-line comment citing
    `B6.md` Deliverable 1.
16. **Nit 16.** Correct the `// src:` lines to Deliverable 7 and add the string table (all 14 keys) to the note.

## Done means

- Each ruling is met. Show in the note that the new checks for rulings 3, 4, 5, 8 and the paste seam of ruling 9
  fail without their fixes.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. Run
  `npm run build:e2e` after source changes, before a single-spec run.
- Green before the CI ticket:
  - typecheck and ESLint;
  - Vitest at `--maxWorkers=2` of `src/features/images` (with coverage at or above the thresholds),
    `src/app/editor/images`, `src/engine/selection`, `src/ui/strings` and `scripts/catalogue-guards.test.ts`;
  - `npm run build`, `check:bundle` (library initial JS within +1.0 KB gz of the `a8536a2` build) and
    `check:dist`;
  - single-spec Playwright at `--workers=2`: `b6-images` on `chromium-landscape` and `webkit-portrait`.
- Then one full CI through the queue:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5888 -r "$PWD" -c 'timeout 4500 npm run ci'`.
  Do not edit the worktree while the run is in its slot, and record the tested head.
- Add a "Fix round" section to `docs/notes/B6.md`: the rulings with commits, the commands with results, the failure
  evidence and the bundle numbers. Commit with clear messages, do not push, then send worker_done with the head and
  the CI result.
