# Rulings B4 — hand-off note

Task `task_6ae16317cfd6` (2026-12-07): apply the coordinator's 12 B4 rulings (`N1`–`N12`) to `docs/task-specs/B4.md`
and write `docs/task-specs/reviews/B4-review.md`. Docs only; no code, no commits (shared worktree).

## Outcome
- **B4.md:** rulings `N1`–`N12` applied (`359` lines, all lines `<= 120` chars/bytes, blank line before every heading,
  zero line-number citations), all `(coordinator: confirm)` and `(proposal)` marks removed, and
  `## Coordinator rulings (2026-12-07)` added at the end:
  - **N1 (Engine extension & lazy fills):** `install(deps)` at composition step 4 registers app-wide the `'template'`
    background, B9's `registerLibraryTemplates` and `registerThumbnailProvider` seams, the thumbnail service, the
    `blobPins` provider (`N5`), and the engine extension `deps.extensions.register('templates', factory)` (`B5 T1`).
    `TemplatesDeps` gains `extensions` and `blobPins` and drops `actions`. The per-engine extension registers the 12
    page actions (`N7`) through `ctx.actions`, removes them in `destroy()`, and owns `templatesStateOf(engine)`
    (`navigatorOpen`, `tab`, `gridOpen`, `returnTarget`), calling `ctx.actions.changed()` on every change. The
    `src/app/editor/installs.ts` B4 block registers only the thin `React.lazy` slot fills (`editor.pageIndicator`,
    `editor.columnFooter`, and `editor.overlay` fill `b4.pagesOverlay`) around `loadTemplatesUi()`, so
    `src/app/editor/pages/**` holds only wrappers and never deep-imports `src/features/templates/**`.
  - **N2 (B1b seams with fixed names):** B1b pre-declares `editor.pageIndicator` and `editor.columnFooter` in its
    `SlotMap` block (`src/app/slots/index.tsx` removed from B4's Allowed paths), pre-wires `toolbarItems.ts` (`addPage`
    -> `page.insertAfter`, `pageNavigator` -> `page.navigatorToggle`, and `moreExtraItems` rows `page.paperTemplate`
    and `page.toggleRightMargin` rendered only while registered), and supplies `PagesApi` methods
    `pageAt(clientPt): { pageId; at } | null`, `scrollToPage(pageId, { smooth? })` and `invalidateBackground(pageId?)`
    with no new `Engine` methods. Removed U1's corner Add Page gate (shipped in U1 amendment 9) and `pageAtPoint`.
  - **N3 (`'template'` background stack):** B1b item 16 stacks backgrounds per kind so B4's step-4 `'template'`
    registration overrides B1b's built-in `plainBackground.ts` without B4 editing or deleting B1b's file.
  - **N4 (Page sizes):** Confirmed `square` = `600 x 600 pt`, `widescreen` (`16:9`) = `768 x 432 pt` landscape /
    `432 x 768 pt` portrait, and custom sizes in `[72, 2880] pt`.
  - **N5 (Custom templates & `blobPins`):** Removed the `blobGc.ts` edit proposal; B4 registers a `blobPins` provider
    returning the `blob` hashes in `pages.customTemplates` (while B2 already counts `template.blob` on non-purged pages
    and B2w wires `pinned: () => blobPins.collect()`). Picker templates stay device-local in v1 (noted in `B4.md`).
  - **N6 (Right margin & bookmarks):** Every template write (`This page`, `All pages`, `New page default`) goes through
    `withTemplate(page, next)` to preserve `marginRight50` and `baseWidthPt`. `getPageMarginGeometry(page)` trusts
    `marginRight50` only when `baseWidthPt` is finite and `page.size.w` is within `0.5 pt` of `baseWidthPt * 1.5`.
    Removed `bookmarkLabel` from `ProceduralTemplateSpec` and `page.template` in favour of B2's
    `PageEntry.bookmarkLabel?: string` (`<= 120` UTF-16 code units, LWW, cleared on un-bookmark in the same
    `history.run`).
  - **N7 (Actions):** Accepted 12 `page.*` action IDs (`page.insertAfter`, `page.insertBefore`, `page.delete`,
    `page.paperTemplate`, `page.duplicate`, `page.moveUp`, `page.moveDown`, `page.reorder`, `page.goTo`,
    `page.toggleBookmark`, `page.navigatorToggle`, `page.toggleRightMargin`). Dropped `page.rotate90` and removed
    Rotate rows from the per-page menu and multi-select footer. Positional actions read `ctx.point` via `pages.pageAt`.
  - **N8 (Duplicate keeps every item):** `page.duplicate` copies strokes with new ids and unchanged bytes, awaits
    `ItemKind.capture?` + `prepareClone?` for live items (cloning kinds without hooks and unregistered kinds as records
    with new ids keeping unknown fields, `D3`), then opens/`history.attach`es the new page doc and writes everything in
    one synchronous `history.run`, or writes nothing and toasts `pages.duplicateFailed` if any `prepareClone` rejects.
  - **N9 (Thumbnails):** Removed `ItemKind.renderThumbnail?`; DOM items draw the schematic text-line block reading
    `style.color` only when `#rrggbb` (zero B5 or `yjs` imports). `contentKey` hashes `THUMB_RENDERER_VERSION`, page
    `size`/`template`/`paper`/`pdf`, every stroke id with its bytes, and every live item record as canonical JSON,
    served with stale-while-revalidate.
  - **N10 (Navigator details):** Drawer is `320 pt` wide; no Move to another notebook row; Outlines tab renders only
    while at least one `OutlineSource` is registered (no B5 heading source in wave 3a; E2E tests with a fake source);
    B7 imports only from `@/features/templates` index.
  - **N11 & N12 (Strings, keys, paths & Wave-1/2 names):** Reuses U1's 43 existing `ia.md` §8 keys (mapping `PaperId`
    to `paper.{white,ivory,mist,slate,oled}`), adds `pages.duplicateFailed`, drops rotate-only keys, and updates
    Allowed paths and Wave-1/2 names.
- **B4-review.md:** Created `docs/task-specs/reviews/B4-review.md` (`claude-opus-5-5` (high) reviewing
  `gemini-4-neon` (high) in `..\b4-pages`, branch `Kav1n/b4-pages`, E2E port `5884`) covering all 7 required probe
  areas.

## Open issues / follow-ups
- None blocking B4 after the coordinator's companion amendments to `B1b.md`, `B2.md`, `B2w.md`, `ADR-0006` §5, and V1's
  cleanup of `05-pages-templates.md` (`320 pt` drawer, removal of Rotate and Move to another notebook rows) noted in
  `N1`–`N12`.
