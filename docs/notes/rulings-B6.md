# Rulings B6 — hand-off note

Task `task_4f2fb45570dc` (2026-12-07): apply the coordinator's shared (`S1`–`S5`) and B6 (`I1`–`I10`) rulings to
`docs/task-specs/B6.md` and write `docs/task-specs/reviews/B6-review.md`. Docs only; no code, no commits (shared
worktree).

## Outcome

- **B6.md:** rulings `S1`–`S5` and `I1`–`I10` applied (`314` lines, all lines `<= 120` chars/bytes, blank line before
  every heading, zero line-number citations), all `(coordinator: confirm)` and `(proposal)` marks removed, and
  `## Coordinator rulings (2026-12-07)` added at the end:
  - **S1–S3 & I4 (Selection, paste source & capture-phase drop):** `EngineExtensionContext.selection: SelectionApi`
    (`S1`); `SelectionApi` gains `registerPasteSource({ id, accepts, paste })` and `registerTapHandler` (`S2`), with B3s
    owning all clipboard paths (`copy`/`cut`/`paste` events, `navigator.clipboard.read()`, and internal/external marker
    dedupe, `S3`). B6 neither wraps `edit.paste` nor listens for `paste`; instead its engine extension registers a paste
    source via `ctx.selection.registerPasteSource` accepting PNG, JPEG, WebP, HEIC and HEIF and placing beside
    `target.besideItemId` when pasted onto a focused B5 text box (`I4`). B6 handles `dragover` and `drop` on `.viewport`
    in the capture phase, calling `preventDefault()` and `stopPropagation()` only when an accepted image file is
    present and passing non-image drops (such as PDFs or text) through untouched (`I4`).
  - **S5, I1 & I2 (Dependencies & pre-committed owner blocks):** B6 depends on every wave-3a task merged (`B3`, `B3s`,
    `B12`, `B11w`, `B4`, `B5`) on top of `B1a`, `B2`, `U1`, `B2w` and `B1b`. `requestBlob` (`createLateRequestBlob(() =>
    services.sync)`) is wired in B6's `compose.ts` block and stays optional in `ImagesDeps` (`I1`). B6 fills its
    pre-committed blocks in `compose.ts` (`installImages`), `installs.ts` (`b6.imagesOverlay`), `toolbarItems.ts` (row
    `'image'` -> `'image.insert'`) and `en.ts`, and uses U1's `crop` icon (`S5`, `I2`, `I9`). All `"if not already
    wired"` hedges were removed.
  - **I3 (Bounded header reader, EXIF orientation, direct resize & WebP/PNG/JPEG encode):** Added `header.ts` (`<= 1 MB`
    zero-dependency header reader skipping segment bodies to parse PNG/JPEG/WebP dimensions and JPEG EXIF orientation
    `1`..`8`). Originals `<= 4096 px` in PNG, WebP or EXIF-1 JPEG keep their exact bytes; non-1 EXIF JPEGs transcode
    upright so `px` is always the upright size and tiles/thumbnails/B7 never need EXIF. Above `4096 px`, decodes
    directly to target size via `createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth, resizeHeight,
    resizeQuality: 'high' })` with fallback, proved on an orientation-6 fixture `> 4096 px`. Encodes WebP at `0.88` and
    keeps it only when `blob.type === 'image/webp'`, else falls back to PNG (for PNG/WebP sources) or JPEG at `0.88`
    (for JPEG/HEIC/HEIF). Retries once via `HTMLImageElement` (`decode()`) before `state.importError`. Keeps HEIC in
    `accept` and requires recording WinCairo/Chromium results plus `8000 × 6000` JPEG time and peak memory in
    `docs/notes/B6.md`.
  - **I5 (Z-order in B3s More menu):** Removed the floating z-order pill and `[` / `]` shortcuts (`[` and `]` belong to
    B3's stroke width actions). B3s's `SelectionActionBar` More menu renders `"Bring forward"` and `"Send backward"`
    (`image.bringForward`, `image.sendBackward`, icon `layers`, titles in B6's `en.ts` block) when the selection holds
    only images.
  - **I6–I10 (Selection, minimum size, B7 seam, crop icon & logistics):** Inserted images select via `ctx.selection`
    (`I6`). Proportional corner drags clamp the uniform scale factor so aspect ratio never distorts, free edge resizes
    clamp the resized side to `24 pt`, initial placement preserves true aspect ratio, and `hitTest` inflates thin sides
    `< 24 pt` to `MIN_IMAGE_PT` (`I7`). Documented for B7 that stored blobs are PNG, JPEG or WebP so B7 transcodes WebP
    and decodes PNG for PDF (`I8`). Set `image.crop` icon to `crop` (`I9`), and confirmed logistics (`I10`).
- **B6-review.md:** Created `docs/task-specs/reviews/B6-review.md` (`gemini-4-carbon` (high) reviewing
  `claude-sonnet-5-5` (high) in `..\b6-images`, branch `Kav1n/b6-images`, E2E port `5888`) covering all 11 required
  probe areas.

## Unresolved rulings or conflicts

- None. Every ruling (`S1`–`S5`, `I1`–`I10`) was applied as written.
