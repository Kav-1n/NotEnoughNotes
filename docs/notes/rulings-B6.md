# Rulings B6 — hand-off note

Task `task_4f2fb45570dc` (2026-12-07): apply the coordinator's shared (`S1`..`S5`) and B6 (`I1`..`I10`) rulings to
`docs/task-specs/B6.md` and write `docs/task-specs/reviews/B6-review.md`. Docs only; no code, no commits (shared
worktree).

- **I3 and I8 revised 10:05: JPEG/PNG only, metadata stripped, per ADR-0005 §7.**

## Outcome

- **B6.md:** rulings `S1`..`S5` and `I1`..`I10` (including the 10:05 `I3`/`I8` revision) applied (`304` lines, all
  lines `<= 120` chars/bytes, blank line before every heading, zero line-number citations), all `(coordinator:
  confirm)` and `(proposal)` marks removed, and `## Coordinator rulings (2026-12-07)` added at the end:
  - **S1..S3 & I4 (Selection, paste source & capture-phase drop):** `EngineExtensionContext.selection: SelectionApi`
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
  - **I3 (revised 10:05 - JPEG/PNG only, lossless metadata strip, direct resize & quality 0.9):** Stored image bytes
    are `'image/jpeg'` or `'image/png'` only and carry zero EXIF, XMP, IPTC or GPS location data (`ADR-0005 §7 as
    amended 2026-12-07`). The bounded `<= 1 MB` header reader (`header.ts`) skips segment bodies and parses pixel
    size, JPEG EXIF orientation (`1`..`8`), and alpha (`IHDR` colour type `4`/`6` or `tRNS`; WebP `VP8X` ALPHA or
    `VP8L` alpha hint). A JPEG with EXIF orientation `1`, or a PNG, with long edge `<= 4096 px` is stored
    byte-for-byte after an in-house metadata strip (JPEG drops `APP1`, `APP13`, `COM` and keeps `SOI`, `APP0`, `APP2`
    ICC, `APP14`, `DQT`, `DHT`, `SOF`, `DRI`, `SOS`..`EOI`; PNG drops `eXIf`, `tEXt`, `zTXt`, `iTXt`, `tIME` without
    CRC recomputation), verified by `createImageBitmap` (with `HTMLImageElement` retry) and falling back to
    re-encoding if stripped bytes fail to decode. Everything else (`> 4096 px` via `createImageBitmap` resize options,
    non-1 EXIF JPEGs, WebP, HEIC and HEIF) re-encodes upright through a canvas as `'image/png'` (when PNG or alpha) or
    `'image/jpeg'` at quality `0.9` (`JPEG_ENCODE_QUALITY = 0.9`; no WebP output and `WEBP_ENCODE_QUALITY` dropped).
  - **I5 (Z-order in B3s More menu):** Removed the floating z-order pill and `[` / `]` shortcuts. B3s's
    `SelectionActionBar` More menu renders `"Bring forward"` and `"Send backward"` (`image.bringForward`,
    `image.sendBackward`, icon `layers`, titles in B6's `en.ts` block) when the selection holds only images.
  - **I6..I10 (`I8` revised 10:05):** Inserted images select via `ctx.selection` (`I6`). Proportional corner drags clamp
    the uniform scale factor so aspect ratio never distorts, free edge resizes clamp the resized side to `24 pt`,
    initial placement preserves true aspect ratio, and `hitTest` inflates thin sides `< 24 pt` to `MIN_IMAGE_PT` (`I7`).
    Stored bytes are JPEG or PNG as ARCH §6.5 specifies (`exportPart` returns `mime: 'image/jpeg' | 'image/png'` and B7
    embeds them directly, with all `"B7 transcodes WebP"` / `"decodes PNG"` text removed, `I8`). Set `image.crop` icon
    to `crop` (`I9`) and confirmed logistics (`I10`).
- **B6-review.md:** Updated `docs/task-specs/reviews/B6-review.md` (`gemini-4-carbon` (high) reviewing
  `claude-sonnet-5-5` (high) in `..\b6-images`, branch `Kav1n/b6-images`, E2E port `5888`) with the revised `I3`/`I8`
  probes.

## Unresolved rulings or conflicts

- None. Every ruling (`S1`..`S5`, `I1`..`I10` as revised at 10:05) was applied as written.
