# C2b — Typed text in the selection PNG, the Copy PNG and the drag preview (builder note)

Date: 2026-12-09 (UTC). Builder: Antigravity (Opus). Reviewer: Neon (`docs/notes/C2b-review.md`).
Branch `Kav-1n/c2b-text-canvas`, base `33c6ac3` (C2 head), E2E port 5958. Spec: the C2b brief (Orca dispatch
`ctx_251a37214c05`; there is no task-spec file), plus the coordinator hand-off `msg_0abc967f2285` (C2 review items).

## Outcome

**Built and verified on every direct run; the one `npm run ci` run is queued (ticket 196) and will not finish by the
02:00 due time** (open issue 11).

- All three flat renders of a selection now carry its typed text, drawn from the editor's own layout: the selection
  PNG from the export sheet, the PNG that Copy writes to the clipboard (the write still starts inside the tap:
  `inGestureTask: true` on WebKit), and the move, resize and rotate preview.
- Same font family, size, weight, style, colour, marks, line breaks, alignment, lists, checklists, emoji and rotation
  as the editor, at the requested scale, in the light-paper print look in both app themes (the dark-theme PNG equals
  the light one). Per line, WebKit matches the screen within about 0.5 px at 2x and Chromium within 1.5 px.
- The seam is one optional `ItemKind.flatRender?` plus `renderPageToCanvas`'s `env.flat`, asked only by
  `renderSelection`; the engine imports no feature (ADR-0002 §2). The ARCHITECTURE §6.5 amendment text is below.
- `renderSelection` waits for each run font (`document.fonts.load`, 3 s fallback) before it draws and encodes. The
  4096 px limit, the errors and the canvas release are unchanged; a failed prepare rejects the render, so no PNG ever
  goes out without its text.
- While a transform previews, the selected text boxes are hidden and repaint no tile, so the text shows once, in the
  preview, until the drop or cancel. Before C2b a dragged box stayed in its old place (the fail-first run shows it).
- Timing (webkit-landscape, ink + 10 boxes against ink only): median pair delta -27, -12 and 0 ms in three runs of
  the final row, budget 50 ms. The probe puts the true extra at about 20–25 ms.
- C2 review hand-off: minor 2 done, nit 3 done (WebKit's "On screen" panel checked), minor 1 deferred (follow-up 1).
- Bundle: main entry -0.01 KB gz (cap +1.5 KB).

## The seam (deliverable 1) and the ARCHITECTURE §6.5 amendment

The smallest seam that keeps ADR-0002 §2 (the engine never imports features): one optional `ItemKind` member, asked
only by `SelectionApi.renderSelection`, and an optional `flat` map on `renderPageToCanvas`'s env.

```ts
// src/engine/types.ts
export type FlatPainter = (ctx: Ctx2D) => void; // page pt (the caller set pt→px); synchronous
export interface FlatRenderEnv {
  readonly page: PageAccessor;
  readonly pageSize: { readonly w: number; readonly h: number };
}
interface ItemKind {
  // …
  flatRender?(item: ItemRecord, env: FlatRenderEnv): Promise<FlatPainter | null>; // dom layer; flat renders only
}
```

- `renderSelection(ids, scale)` (engine.ts) keeps its synchronous ink-only path when no selected `dom` item has a
  kind with `flatRender`. Otherwise it asks every such kind (in item order) for a painter, awaits them all (a
  synchronous throw also rejects), then draws once: ink and canvas items, then the painters in item order, under
  `setTransform(scale, 0, 0, scale, 0, 0)`, and encodes. A rejected prepare rejects the render (no partial PNG);
  the 4096 px limit, its errors and the canvas release are unchanged.
- `renderPageToCanvas` gains `env.flat?: ReadonlyMap<itemId, FlatPainter>` and paints the painters of the page's
  `dom` items after the canvas layer. Live tiles never pass it, so tiles never draw text (the DOM host shows it).
- Thumbnails (N9, `src/features/templates/worker.ts`) are untouched: they keep the schematic lines.
- Tile exclusions (`excludeFromTiles`) now also hide excluded `dom` hosts (`visibility: hidden`, `pageView.ts
  syncHidden`/`applyHidden`), restored when the last exclusion ends, so the transform preview (which now carries the
  text) never shows a text box twice or leaves one behind. An excluded `dom` item repaints no tile
  (`pageView.tileBounds` gives it no tile area: tiles never draw it), so a 10-box selection's first preview frame no
  longer waits behind tile repaints over the boxes (the probe measured blob → image 14 ms longer with text before
  this change).
- The text kind implements it in `src/features/text/flat.ts` (`flatRenderText`): it lays the box out off-screen in a
  light-paper stage with the same host and root styles as the live mount (`styleBox`, new `box.ts`, used by both),
  waits for the run fonts (`document.fonts.load` per font, 3 s fallback), reads the laid-out runs, decorations and
  markers from the DOM (Range rects), and returns a painter that replays them on the canvas.

**Amendment text for ARCHITECTURE §6.5 (for the coordinator to apply):**

> Amended 2026-12-09 (C2b): `ItemKind.flatRender?`, so flat renders of a selection draw `dom` items;
> `excludeFromTiles` hides excluded `dom` hosts.

In the `ItemKind` block, after `exportPart?`:

```ts
  flatRender?(item: ItemRecord, env: FlatRenderEnv): Promise<FlatPainter | null>;   // dom layer; flat renders only
```

and next to it:

```ts
interface FlatRenderEnv { readonly page: PageAccessor; readonly pageSize: { w: number; h: number } }
type FlatPainter = (ctx: Ctx2D) => void;   // page pt (caller set pt→px); synchronous
```

Prose paragraph:

> **Flat renders.** Only `SelectionApi.renderSelection` asks for them (the selection PNG, the Copy PNG and the
> transform preview). A `dom`-layer kind with `flatRender?` lays the item out off-screen exactly as `mount?` shows
> it on light paper, loads its fonts (3 s fallback), and resolves a synchronous painter, or `null` when nothing
> shows. The engine draws ink and canvas items, then the painters in item order at the requested scale, and encodes
> once. Live tiles never ask; thumbnails keep their schematic lines (N9). A kind without `flatRender?` is left out of
> flat renders; a rejected prepare rejects the render. An excluded `dom` host (`excludeFromTiles`) is
> `visibility: hidden` until its last exclusion ends, and repaints no tile (tiles never draw it).

Amendment log line:

> 2026-12-09 · C2b · §6.5 · `ItemKind.flatRender?` (+`FlatRenderEnv`, `FlatPainter`) for DOM-layer items in
> `renderSelection`; `excludeFromTiles` also hides excluded `dom` hosts.

## Files changed

| File | Change |
|---|---|
| `src/engine/types.ts` | `FlatPainter`, `FlatRenderEnv`, optional `ItemKind.flatRender?`; `excludeFromTiles` doc names the DOM hosts. |
| `src/engine/render/renderPage.ts` | `env.flat?`: paints the prepared painters of the page's `dom` items, in z-order, after the canvas layer. |
| `src/engine/core/engine.ts` | `renderSelection` prepares the selected `dom` items' flat renders, waits, draws once, encodes (ink-only path unchanged and synchronous); the exclusions callback hides `dom` hosts and invalidates tiles only for what tiles draw. |
| `src/engine/core/pageView.ts` | `applyHidden` / `syncHidden` (excluded `dom` hosts hidden, also when created while excluded); `tileBounds`. |
| `src/engine/render/exclusions.ts`, `src/engine/selection/index.ts` | Doc comments only. |
| `src/features/text/box.ts` (new) | `styleBox`: the host and root styles, shared by the live mount and the flat stage so they cannot drift. |
| `src/features/text/flat.ts` (new) | `flatRenderText` = `layoutFlatText` (off-screen light-paper stage, fonts, one DOM read into a plan) + `paintFlatText` (replays the plan on a canvas). |
| `src/features/text/kind.ts` | Uses `styleBox`; `flatRender: flatRenderText`. |
| `src/features/export/plan.ts`, `session.ts` | C2 review minor 2 (cancel checks). |
| `src/engine/core/engine.test.ts`, `src/engine/render/renderPage.test.ts`, `src/features/text/flat.test.ts` (new), `src/features/export/plan.test.ts`, `src/features/export/selectionExport.test.ts` | Unit tests (table below). |
| `e2e/c2-selection-export.spec.ts` | The PNG text row loses `test.fail` (renamed `[SEL-2] the selection PNG carries its typed text`); `compareShot` awaits `img.decode()` (C2 review nit 3). |
| `e2e/c2b-text-canvas.spec.ts` (new) | Copy, drag, fidelity and timing rows. |

`src/engine/selection/clipboard.ts` and `transform.ts` are unchanged: both call `env.renderSelection`, which now carries
the text. Copy still hands the unsettled promise to `ClipboardItem` synchronously, so the write stays inside the tap on
WebKit (checked by the Copy row: `inGestureTask: true`, `event: click`, `userActivation.isActive: true`).

## Decisions (and why)

1. **Read the editor's own layout, not a second layout engine.** `flat.ts` renders the box with the same
   `renderStatic` DOM, `styleBox` styles and `.root` class as `mountText`, in an off-screen stage, and reads every
   word's position and baseline (Range rects plus a baseline probe), the computed font, colour, letter-spacing,
   decorations, list markers and checkboxes. Line breaks, alignment, wrapping and emoji fallback are therefore the
   browser's own. One stage serves all the boxes of a render (ref-counted), so the document styles and lays them out
   once.
2. **The light-paper print look in every flat render, in both app themes** (C2 ruling 4). The transform preview uses
   the same render, so a dragged box on dark paper previews in light-paper colours, as its ink already does (C2);
   a dark-paper preview for ink and text alike is a follow-up.
3. **No PNG without its text.** A prepare that rejects (or throws) rejects `renderSelection`; the caller's existing
   error path reports it. A font that fails or takes over 3 s (`FLAT_FONT_WAIT_MS`) draws in the fallback the DOM
   itself would use.
4. **Hide the excluded DOM host** rather than make the text kind consult exclusions: the engine owns both, so no
   feature changes and no new seam.
5. **List marker placement by engine**: the canvas cannot ask where the browser put a `::marker`, so `flat.ts` uses
   WebKit's and Blink's measured formulas, picked by user agent (open issue 3).
6. **No plan cache**: each render reads the live DOM-equivalent layout; a cache would hide the cold cost and risk a
   stale plan after a remote edit. Only the baseline probe of a loaded font is kept (keyed by font, line height, DPR).

## Deviations

- The brief suggested feeding the seam from the measured runs `exportPart` produces. `measureText`'s
  `MeasuredTextRun`s carry boxes only: no baseline, weights 400/700 only, no letter-spacing, no per-word positions and
  no marker geometry, so text painted from them lands off the editor's baseline and breaks the pixel match. `flat.ts`
  uses the same off-screen `renderStatic` render and reads a richer plan from it. Follow-up: give the PDF and SVG
  writers the same plan (their text has the same gaps).
- The timing row measures ink-only and ink + text drags in turns on one page (the 10 boxes are on the page for both;
  only the selection differs), in balanced order (ink first in even pairs, text first in odd ones) and each after the
  same `selection.clear`, and gates on the median of the 15 pair differences, not on the difference of two batch
  medians: on this server one drag swings by about 100 ms (load 16–40 on 16 cores) and two batches run minutes apart
  drift apart. The budget (50 ms) is unchanged. Each measured drag now ends with `selection.cancel` (as the drag row
  does), so nothing moves between drags.
- There is no `docs/task-specs/C2b.md`; the brief is the dispatch text.

## C2 review items (hand-off `msg_0abc967f2285`)

- **Minor 2: done.** `buildExportPlan` calls `throwIfAborted(signal)` before `readNotebook`; `selectionPng` calls it
  right after `request.renderSelection(...)` (before the decode) and again before `canvasBlob(canvas)`. Tests:
  `plan.test.ts` "reads nothing when cancelled before it starts (C2 review minor 2)" and `selectionExport.test.ts`
  "stops before the decode and the encode when cancelled during the engine render (C2 review minor 2)".
- **Nit 3: done.** `compareShot` awaits `img.decode()` on every image before it takes the shot. Checked on
  webkit-landscape with `SHOTS=1` (`[SEL-2][PDF-2] lasso ink, text and an image…` passed, 00:25): the "On screen"
  panel of `webkit-landscape-compare-png.png`, `-svg.png` and `-pdf.png` (`.shots/C2b/`) shows the selection (it was
  blank in the review), and the PNG panel now carries "Selected words" where the screen shows it. The SVG and PDF
  panels still draw that line about 13 pt lower than the screen (read off the shots): B7's inherited text baseline
  offset (C2 review, open issue 5), not touched here; follow-up 3 would fix it.
- **Minor 1: deferred** (not small). All three consumers assume a page-sized image: `selectionPng` crops the
  page-sized render with `page.crop`, the transform preview places the image at the page origin, and Copy writes the
  page-sized PNG. A crop-rect render changes the `renderSelection` contract and all three consumers and their tests.
  It matters more than the review's 134 ms on 512 strokes suggests: WebKit encodes the PNG synchronously inside
  `toBlob`, about 130–160 ms for a full A4 page at 2x on this server, on every drag start, ink-only included (it
  predates C2b). Follow-up 1 below.

## Feature → test

| Feature | Tests |
|---|---|
| Selection PNG (export sheet) carries the text | E2E `[SEL-2] the selection PNG carries its typed text` (`c2-selection-export.spec.ts`, was `test.fail`); unit engine "draws a DOM item over the ink once its flat render is prepared, in page pt at the image scale (C2b)", renderPage "C2b: draws the prepared flat renders of DOM items over the ink, in z-order, in page pt" |
| Copy PNG carries the text; the write stays in the tap | E2E `[SEL-2] Copy writes a PNG that carries the typed text, inside the tap` (chromium-landscape, webkit-landscape) |
| Drag preview carries the text; the box leaves its old place; never twice | E2E `[SEL-2] a dragged selection previews its text, which leaves its old place until the drop` (chromium-landscape, webkit-landscape, webkit-portrait); unit engine "hides an excluded DOM item host until its last exclusion ends, and makes a host hidden while excluded (C2b)" |
| Font, size, weight, style, colour, marks, headings, lists, checklists, quotes, code, alignment, emoji, rotation; same PNG in both themes | E2E `[SEL-2] the Copy PNG draws every text style as the editor does, the same in both themes`; unit `flat.test.ts` (20 tests) |
| Fonts awaited, fallback on failure or stall | unit flat "draws in the fallback font when a font fails to load or stalls" |
| No partial PNG; ink-only unchanged; live tiles and thumbnails never draw text | unit engine "rejects without drawing or encoding when a flat render fails, synchronously or not (C2b)", "draws only the ink when the DOM items have nothing to draw or no flat render (C2b)"; renderPage "C2b: never draws a DOM item without a prepared flat render (live tiles, thumbnails)"; the engine exclusion test asserts no tile repaint for a DOM item |
| First preview frame + at most 50 ms for 10 boxes | E2E `[SEL-2] text boxes add at most 50 ms before the first preview frame` (webkit-landscape) |
| C2 review minor 2 | unit plan and selectionExport tests above |
| C2 review nit 3 | `compareShot` in E2E `[SEL-2][PDF-2] lasso ink, text and an image, then Share as image exports a cropped PNG, SVG and PDF` (`SHOTS=1`, webkit-landscape; shots inspected) |

## Commands and results

All runs: `. scripts/env.sh` first, `nice -n 10`, Playwright through `dbus-run-session` with `--workers=1`
(`E2E_PORT=5958`), against `npm run build:e2e` output; one spec file and one project per run.

Logs were in `/tmp/c2b-logs` (removed at hand-off; the numbers are here).

1. **Changed-file checks**: `check-changed.sh -b 33c6ac3` (00:24–00:28): 19 files; Prettier, ESLint and `tsc` (4
   projects) clean; `vitest related` 91 files, 1072 tests passed. **PASS.**
2. **Unit**: `npx vitest run src/engine src/features/text src/features/export --maxWorkers=2` (00:23): **94 files,
   1441 tests passed.**
3. **Fail-first unit**: the new and changed tests on a copy of `33c6ac3`: 5 files failed, 7 tests failed and 65
   passed; `flat.test.ts` fails at import (no `flat.ts`); the engine exclusion test's no-repaint assertion fails on
   the old engine (25 tile calls, 0 expected).
4. **Fail-first E2E**: the new spec on the same copy (with its own `build:e2e`), chromium-landscape,
   `-g "Copy writes|dragged selection"` (00:27): **2 failed, as they should**. Copy: 0 dark pixels on "Copied words"
   (more than 20 expected). Drag: `{ visibility: 'visible', homeHasText: true, awayHasText: false }` instead of
   `{ visibility: 'hidden', homeHasText: false, awayHasText: true }`: the box stayed in its old place and the
   preview had no text.
5. `npm run build:e2e` at the final source (build 12, 00:15); no source change since.
6. `e2e/c2b-text-canvas.spec.ts`, **webkit-landscape**, full spec (00:28): **4 passed** (Copy, drag, fidelity, and
   timing with a 0 ms pair delta).
7. Same spec, **chromium-landscape** (00:23): **3 passed, 1 skipped** (the timing row is WebKit-only).
8. Same spec, **webkit-portrait**, drag row (00:23): **passed**.
9. `e2e/c2-selection-export.spec.ts`, **chromium-landscape**, full spec (00:24): **6 passed**, including the PNG
   text row (no longer `test.fail`) and the Export sheet axe row in light and dark.
10. Same spec, **webkit-landscape**, `SHOTS=1`, the export, PNG-text and Cancel rows (00:25): 2 passed, 1 skipped
    (the PNG text row is Chromium-only by C2's design; the c2b Copy and fidelity rows cover WebKit through the same
    render). The nit 3 shots were inspected.
11. The timing row's earlier webkit-landscape runs, while it was redesigned: see Timings.
12. **Bundle**: `node scripts/bundle-report.ts --base 33c6ac3` (00:24): see Bundle.
13. **CI**: `ci-slot.sh -p 5958 -r "$PWD"` (default `timeout 2700 npm run ci`), started at 00:29:44 at `4177fc2`. The
    pre-flight (Prettier and ESLint on the changed files) passed and it joined the line at 00:29:52 as **ticket 196**,
    fourth in line (three ahead), both slots held by the hotfix runs. Log:
    `~/.local/state/NotEnoughNotes/ci-logs/c2b-text-canvas-20261210-002944.log`. Status at hand-off: open issue 11.

## Timings (deliverable 4; webkit-landscape, 1180 × 820)

Budget: the first preview frame of a selection of ink + 10 text boxes at most 50 ms after the same selection without
the boxes. Measured from the pen down to the first frame whose preview image has decoded (`previewLatencyMs`).

| Build | Method | Ink only (median) | Ink + 10 boxes (median) | Delta |
|---|---|---|---|---|
| 9 | two batches of 7 | 310 ms | 383 ms | 73 ms |
| 10 | two batches of 7 (stage shared per render) | 285 ms | 348 ms | 63 ms |
| 11 | two batches of 7 (cached probes, one layout pass) | 336 ms | 402 ms | 66 ms |
| 12 | 7 interleaved pairs, difference of medians (no tile repaint for DOM items) | 271 ms | 288 ms | 17 ms |
| 12 | same, inside the full spec run | 420 ms | 480 ms | 60 ms |
| 12 | 15 pairs, ink always first, only the ink drags after a clear, median of pair deltas (2 runs) | 460, 326 ms | 327, 296 ms | -117, -15 ms |
| 12 | **final row**: 15 pairs, balanced order, the same clear before both, median of pair deltas (2 runs) | 367, 296 ms | 337, 291 ms | **-27, -12 ms** |
| 12 | **final row, inside the full spec run** (4 of 4 passed) | 278 ms | 273 ms | **0 ms** |

The sequential batches (builds 9–11) put every text drag minutes after every ink drag, after 10 boxes were typed,
so the server's drift and the page's new DOM fell on the text side only. The third design cleared the selection
(which moves focus to the canvas) before the ink drags only, which slowed them; the final design gives both sides the
same steps and order. Its delta of -27 to 0 ms fits the probe below: with ink only, `renderSelection` draws and
encodes inside the pointerdown handler and React's render waits behind WebKit's encode; with text, the handler
returns at once and React renders while the fonts load. Both do the same work in a different order.

Where the time goes (build 11, an instrumented copy of the row, medians of 6): the pointerdown handler returns at
3 ms; a React render runs to 14 ms; the 10 font loads take 2 ms and the 10 DOM reads 3 ms; `toBlob` is called at
21–28 ms (ink only: 2–7 ms). **WebKit then encodes the PNG synchronously inside `toBlob`: 130–160 ms at 2x in both
cases**, the bulk of every first frame and of its noise. The ink-only render already pays the React render after
`toBlob`, so the true extra for 10 boxes is about 20–25 ms (fonts, reads, the draw, and a larger PNG to decode).

## Fidelity (deliverable 5)

The fidelity row pastes the same styled boxes as the editor shows them, copies them, and compares each line's ink rows
on screen (2x screenshot crops on whole CSS px) with the PNG's. Gate: line count equal, line tops and bottoms within
1 px at 2x, ink centre within 1.5 px, line ends within 4 px.

- **webkit-landscape** (every iPad browser's engine): plain 0.02 px, bold-italic 0.00, colours 0.02, marks 4/4 lines
  0.16, headings 4/4 0.03, blocks 8/8 0.50 (edges ≤ 1; the checkbox line's top differs by 7 px because WebKit-GTK's
  native unchecked box has a light border the PNG draws in `#767676`: excluded and reported, open issue 2),
  paragraph alignment 7/7 0.05, emoji 2/2 0.02, rotated 0.52 (edges ≤ 1). Line ends within 3 px.
- **chromium-landscape**: plain 0.99 px, bold-italic 1.00, colours 1.00, marks 3/3 lines 1.32 (Chrome wraps that box
  one line shorter than WebKit; each engine's PNG matches its own screen), headings 4/4 1.00, blocks 8/8 1.09,
  paragraph alignment 7/7 1.01, emoji 2/2 1.08, rotated 0.59; line tops and bottoms within 1 px everywhere (the
  baseline rounding of open issue 1), line ends within 2 px.
- Both themes: the dark-theme Copy PNG is byte-for-byte the light one's pixels (`differ: 0`).

## Screenshots (`.shots/C2b/`, not committed; inspected)

Per project (`chromium-landscape`, `webkit-landscape`): `style-plain`, `style-bold-italic`, `style-colours`,
`style-marks`, `style-headings`, `style-blocks`, `style-paragraph-align`, `style-emoji`, `style-rotated` (each the
on-screen box beside the PNG crop of the same box at 2x), `drag-preview` (mid-drag: the preview carries the ink and the
text, nothing stays behind) and `dark-theme-selection` (the dark editor; its PNG equals the light one). Plus
`webkit-portrait-drag-preview`, and C2's `webkit-landscape-compare-png`, `-svg` and `-pdf` (the nit 3 check).
Inspected at 00:24 and 00:26 on build 12: text, styles and positions match; no doubled or left-behind text; the
"On screen" panels are drawn.

## Bundle

`node scripts/bundle-report.ts --base 33c6ac3` (`/tmp` log, 00:24): **initial JS (main entry) 194.3 → 194.2 KB gz
(-0.01 KB; cap +1.5 KB)**. The editor route set grows 226.8 → 230.9 KB gz (+4.1 KB: `flat.ts` and `box.ts` in the
text feature chunk, which loads with the editor), within its 250 KB budget. No new package, no new icon.

## Open issues

1. **Chromium baseline rounding**: Chrome puts each line's baseline on a whole device pixel, so a line can sit 1 px
   (at 2x) off the canvas's; WebKit matches to the pixel. Within the gate ("over 1 px" is a defect).
2. **Checkbox border**: WebKit-GTK draws the native unchecked checkbox with a light border; the PNG draws `#767676`
   (Chrome's and iPadOS Safari's look, unverified on a device). An app-drawn checkbox would make both the same.
3. **User-agent check for list markers** (`flat.ts`): WebKit and Blink place `::marker` differently and the canvas
   cannot ask. A browser that reports neither falls back to Blink's placement.
4. **Decoration heuristics**: underline and line-through positions come from the font's metrics as each engine
   places them (Chromium's line-through centre is measured, -1.32 px); a new font may need its own numbers.
5. **PDF and SVG text** keep `MeasuredTextRun`'s gaps (above). Not in scope; follow-up 3.
6. **Light-paper preview on dark paper** (decision 2), for ink as for text.
7. **Full-page render and WebKit's synchronous encode** (minor 1, deferred): about 150 ms on the main thread at
   every drag start and every Copy.
8. **Timing gate on a loaded server**: the final row passed 3 of 3 runs (pair deltas -27, -12 and 0 ms) at load
   28–30 on 16 cores. One drag still swings by about 100 ms here, so a load spike could still fail the row; the median
   of 15 pair differences makes that rare. The probe's figure (about 20–25 ms for 10 boxes) is the better measure of
   the real cost. No iPad was available to check it on a device.
9. Headless Chromium rejects the real clipboard write with `NotAllowedError` (no permission prompt in headless
   runs); the Copy row checks the call, its types and its timing there, and the real write on WebKit.
10. A system `pointercancel` during a drag commits the move rather than cancelling it (pre-existing B3s behaviour,
    seen while writing the timing row, which now cancels through `selection.cancel`).
11. **Queue**: `npm run ci` was queued at 00:29:52 as ticket 196, fourth in line behind tickets 193 (q2-a11y), 194
    (hf4c-notes) and 195 (fitnessAppAttempt ch1-review), with both slots held by the hotfix runs (release-hf5 since
    00:07 and rc-hf5-b since 00:20, 5400 s limits). At hand-off (00:33) it had waited 3 minutes and not started; at
    this pace it starts after 02:00. In its log,
    `~/.local/state/NotEnoughNotes/ci-logs/c2b-text-canvas-20261210-002944.log`, the line
    `heavy.sh: running in slot … at …` gives the start time (so the full wait) and the tail gives the result. It runs
    on this worktree at the head it finds then (this note's commit; the source is unchanged since `4177fc2`). It was
    started under `setsid`, so it should outlive this worker's shell (unverified). Please do not run E2E on port 5958
    in this worktree until it ends.

## Follow-ups

1. **Crop-rect selection render** (minor 1): `renderSelection(ids, scale, rect?)` or a variant that renders only the
   selection's bounds, with the three consumers updated; and a preview that skips the PNG round trip (draw the
   canvas or an `ImageBitmap`, or encode off the main thread), since WebKit's synchronous encode costs about 150 ms
   per drag start today.
2. A dark-paper flat render for the transform preview (ink and text).
3. Give the PDF and SVG writers `flat.ts`'s plan (baselines, any weight, letter-spacing, marker geometry).
4. An app-drawn checkbox (open issue 2).

Draft `docs/KNOWN_ISSUES.md` lines (for the coordinator):

> - **Selection renders draw the whole page** (C2b, C2 review minor 1): the selection PNG, Copy and the move preview
>   render the full page at 2x and WebKit encodes it synchronously (about 150 ms on the main thread per drag start
>   or Copy). Follow-up: a crop-rect render and a preview without the PNG round trip.
> - **Transform preview on dark paper** shows ink and typed text in light-paper colours until the drop.
> - **Checkbox outline** in a selection PNG is `#767676`; WebKit-GTK's editor shows a lighter native box.

## Done checklist (`_feature-common.md`)

- [x] PRD acceptance criteria for my features are tests, and they pass: SEL-2's "the selection PNG carries its typed
      text" (C2's row, no longer `test.fail`), the c2b Copy, drag, fidelity and timing rows, and the unit tests (Feature
      → test).
- [x] Plugged in only through registries, actions and `install(deps)`; no forbidden imports: the text kind adds
      `flatRender` to its own `ItemKind`; `flat.ts` and `box.ts` import engine types, the model and `@/ink/color`; the
      engine imports no feature.
- [x] Every gesture- or shortcut-bound action has a visible control: no new action or gesture (Copy, Share as image
      and the drag are unchanged).
- [x] All strings in the catalog; no placeholder content: no new strings.
- [x] Writes through accessors/DocStore with origins; one undo step per operation: no writes (render-only); the
      transform's commit path is unchanged.
- [x] Background work on scheduler lanes; nothing during contact; lazy loading keeps bundle budgets: work runs only
      for Copy, the export and a transform's existing pen-down preview render (about 5–8 ms more for 10 boxes, async);
      nothing during ink contact; main entry -0.01 KB gz, editor set +4.1 KB within its 250 KB budget.
- [x] Light/dark, 320–1366 pt, finger/Pencil/mouse/keyboard checked; screenshots inspected: no new UI. Checked light
      and dark, webkit-landscape (1180 × 820), webkit-portrait and chromium-landscape, a pen drag, a Copy tap and a
      keyboard cancel. The renders are in page pt and do not depend on the window width, so there was no 320 pt run.
      Shots inspected.
- [x] axe clean in both themes; reduced motion and transparency respected: no new UI; C2's selection Export sheet
      axe row passes in light and dark (chromium-landscape, 00:24); no motion added.
- [x] Any glyph I drew follows `iconography.md` §0 and its real-size sheet is committed and named in my note: no
      glyph.
- [ ] `npm run ci` green at the final commit (tail pasted in the note): queued as ticket 196, not finished by the due
      time (open issue 11).
