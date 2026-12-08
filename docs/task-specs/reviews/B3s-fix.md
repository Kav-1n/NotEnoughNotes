# B3s-fix — coordinator rulings on the B3s review (2026-12-08)

Review: `docs/notes/B3s-review.md` on `Kav-1n/b3s-selection` (`b47a9b2`), by gemini-4-carbon, of the code at
`11b2a0d` (code identical to the CI head `69422c6`). Verdict FIX NEEDED: 2 blockers (issues 1 and 2), 7 major (3 to
9), 7 minor (10 to 16) and 3 nits (17 to 19). The coordinator accepts every finding and rules the questions the review
leaves open: read-only selection (ruling 8), the `Delete` chord and the two added action ids (ruling 11) and keyboard
vertex editing (ruling 7).

The fixer is claude-sonnet-5-5, the B3s builder, in its worktree on `Kav-1n/b3s-selection` (port 5882);
gemini-4-carbon re-checks. First run `git merge Kav1n/feat-notenoughnotes-ipad-app`: integration now holds B9, B9i,
OB3b's wave-3b owner blocks and `d6c083e` (already cherry-picked here). Keep both sides of every owner block when you
resolve conflicts. Paths: B3s's allowed paths (`docs/task-specs/B3s.md`), the exceptions B3s already holds
(`src/engine/core/defaults.ts`, `SelectionStrings` in `src/engine/types.ts`), the new files these rulings name and the
exceptions named in rulings 1 and 6.

## Rulings

1. **Issue 1 blocker, Move to page.** The move must not depend on scrolling, and it mints new ids.
   - **New engine seam** (named exception in `src/engine/layout/docs.ts`, in the `pages` object of
     `src/engine/core/engine.ts` and in `src/engine/types.ts`; tests in `docs.test.ts` and `engine.test.ts`):
     `PagesApi.hold(pageId): PageHold`, with `PageHold = { readonly ready: Promise<PageAccessor | null>; release():
     void }`. Holds are counted per page. A held page counts as wanted, so `setWanted` never closes it, and it is open
     and attached to history before `ready` resolves. `ready` resolves `null` for an unknown page, a failed open or
     after destroy. `release()` is idempotent; the last release of a page outside the wanted window closes it. The
     member is required on `PagesApi`, as `excludeFromTiles` is.
   - **Do this ruling last.** B1b-fix Stage B rewrites `docs.ts` and `engine.ts`, so build the seam on top of Stage B
     once it is on integration (merge integration again first). If everything else is done and Stage B has not
     landed, message the coordinator and wait.
   - **`move.ts`**, in this order: (1) capture the selected strokes, item records and `capture?` payloads from the
     source; (2) hold the source and the target and await both `ready` promises with a timeout on the engine clock
     (`scheduleClockTimer` from `@/lib/clock`): no polling and no scroll before the write; (3) await every
     `prepareClone`; (4) check again that the selection is unchanged, the target is writable and history is not busy;
     (5) one multi-doc `history.run` writes the strokes on the target with new ids from `env.ids.newId()` and
     `createdAt = env.hlc.now()` in source order, creates the items with new ids through `createItem`, clamps the
     placement into the target page (ruling 4) and deletes the originals on the source; (6) select the moved content
     on the target, jump there with an instant `scrollToPage`, then release both holds. Every abort path writes
     nothing, releases both holds and announces `pasteFailed`.
   - **Tests** with the real `createPageDocs` and `NotebookHistory` over at least 15 pages: page 1 to page 2 and page
     1 to page 12 both succeed with new ids; one undo restores both pages and one redo re-applies both; a rejecting
     `prepareClone` writes nothing; a clock that never advances does not hang (the timeout aborts); the clamp; a
     selection changed during the awaits writes nothing. Show in the note that the page-12 and new-id tests fail on
     `11b2a0d`.
2. **Issue 2 blocker, Escape during a gesture.** `selection.cancel` aborts the active claim. Add an engine-private
   `setActiveCancel(fn | null)` to `SelectionController` (or an equivalent in `claims.ts`): the lasso, transform,
   shape-vertex and move-here claims register their abort when they start and clear it when they end.
   `selection.cancel` is enabled while `phase` is `lasso`, `transform`, `shape` or `moveHere`, and calls it. The abort
   does what `onPointerCancel` does today: the preview goes, tile exclusions are released, the box and the snapshot
   are restored, any preview URL is revoked, no history is written and nothing is announced (B3s item 1); a later move
   or up for that pointer does nothing; move-here is disarmed. Unit tests for each claim type (Escape mid-gesture, then
   move and up: no write, no entry, exclusions released) that fail on `11b2a0d`.
3. **Issue 3 major, menu Paste.** Step 1 of C1 rule 5 applies only to a fresh copy: use `clipboardIsFresh()`, not "the
   internal clipboard is not empty", so a stale copy no longer blocks `navigator.clipboard.read()`. Add the C1 rule 9
   unit test (a stale copy loses to a newer external image) and the Chromium E2E of ruling 16.
4. **Issue 4 major, the clip and placement.** The clip follows item 8 exactly: `version`, `clipId`, `copiedAt`,
   `sourceNotebookId`, `sourcePageId`, `bounds`, strokes relative to `bounds`, items `{ kind, record, blobRefs,
   payload? }`. Paste places the content: centred on `ctx.point` when there is one; else, on the source page, offset by
   `PASTE_OFFSET_PT` times the paste count; else (another page or notebook) centred in the viewport. Then clamp the
   bounds into the page; content larger than the page aligns its top-left corner with the page's (0, 0). Duplicate
   clamps the same way. Tests use the review's probe values: a paste at (590, 770) on a 612 × 792 page stays inside it,
   and a paste onto page 2 without a point lands at its centre (306, 396).
5. **Issue 5 major, recolour and stroke width.**
   - A mixed selection recolours pen strokes only; highlighter strokes keep their colour. A highlighter-only
     selection shows `HIGHLIGHTER_PALETTE`. The palette is one row above or below the bar (04 §1), never inline in it.
   - Stroke width is a U1 `Stepper` stepping by index over the pen quick widths `[1, 2, 4]` pt; it re-weights pen
     strokes only and is hidden when no pen stroke is selected. It shows the quick width nearest the first selected
     pen stroke's width. One `history.run` per step.
6. **Issue 6 major, boundaries.**
   - The `src/engine/core/engine.test.ts` snapshot-literal edit is accepted as a named exception (`SelectionSnapshot`
     stays strict).
   - Remove `import type { InstallStatus } from '../tools'`; declare a local structural type
     (`{ readonly readOnly: () => boolean }`) in `selection/index.ts`.
   - **Named exception:** `SelectionActionBar.tsx` and `TransformOverlay.tsx` may import `engineRuntime` from
     `@/engine/core/engine` and read only `camera.toClient`, `camera.subscribe` and `pages.list()`; nothing else in
     B3s imports `@/engine/core`. The page count comes from `getSnapshot('page').total`. A public read-only camera
     seam replaces this later (KNOWN_ISSUES).
7. **Issue 7 major, the bar, the fade and vertex taps.**
   - The bar never covers a drawn handle's 44 × 44 hit zone. Above the box: bar bottom = rotate pill top − 14 pt.
     Below the box: bar top at least 22 pt below the box (outside the bottom handles' hit zones). With no handles
     drawn (read-only): 14 pt from the box either way. Extend `placeSelectionBar.test.ts` (both sides, the
     safe-area clamp, read-only).
   - The bar fades to `opacity: 0` with `pointer-events: none` while `phase` is `lasso`, `transform` or `shape`
     (`micro` motion token; instant under reduced motion).
   - WCAG 2.5.7 for vertices, in the engine claims: a tap on a node arms it and announces a prompt (a new string key;
     list it for V1); the next tap on the page moves that vertex there with the same snapping, in one `history.run`;
     `selection.cancel` disarms. Nodes stay 12 pt with 44 × 44 hit zones and are not drawn in read-only.
   - Keyboard vertex editing is deferred: it needs new action ids and a focus model that does not fight the keymap.
     The coordinator records it in KNOWN_ISSUES for Q2, which audits 2.1.1.
8. **Issue 8 major, read-only and reactivity.**
   - Ruling on the item 1 and item 15 tension: entering read-only clears the selection. In read-only, selecting is
     through `edit.selectAll` (⌘A) only; Copy and Share as image work on that selection. There are no lasso, tap or
     box claims (the router drops the interceptor in read-only, `engine.ts:939`). Handles and vertex nodes are not
     drawn, and every writing control (Recolor, Move to page…, both Steppers, Cut, Duplicate, Delete, Convert) is
     `disabled` or `aria-disabled` from its action's `enabled`. Read-only lasso and tap selection go to KNOWN_ISSUES.
   - The claims also skip box, handle, vertex and move-here when `env.status.readOnly()` is true.
   - `TransformOverlay` subscribes to the `status` topic. The action subscriptions in `SelectionActionBar` and
     `CanvasContextMenu` use a version counter bumped in the `subscribe` listener, not `list().length`.
   - The selection clears when `pages.currentId()` changes to a page other than the selection's page, on entering
     read-only, and when every selected id is deleted remotely. Unit tests for each, plus the review's probes P2,
     P10, P11a and P11b as tests.
9. **Issue 9 major, nudge coalescing and the ⌘X dedupe.**
   - A keyboard nudge opens one `history.group` on the first keydown of a chord and runs every repeat inside it. The
     group ends on that key's `keyup` (B3s listens on `window` in the capture phase only while a group is open), on
     another chord, on `blur` or `visibilitychange`, on a selection change, or after `NUDGE_GROUP_IDLE_MS` = 1000 ms
     without a repeat (provisional, in `constants.ts`; Q1 tunes it). The nudge stays enabled while its own group is
     open. Nudges from other sources stay one `history.run` each. Test: 4 repeats then keyup make one entry, and one
     undo restores the start.
   - ⌘X: in `onCopyCut`, run the `isDuplicate` check before the empty-selection return, so a native `cut` that arrives
     second still calls `preventDefault` and writes the same marker (C1 rule 7). Test both orders.
10. **Issue 10 minor.** `lassoHits` queries `env.hit.strokesInRect` over the path bounds first; `state.ts`, `ops.ts`
    and every selection path skip strokes that fail `canRender` (D3).
11. **Issue 11 minor, the action table.**
    - `selection.selectAt` uses the title key `selection.select`. `edit.selectAll` is enabled only when the page has
      selectable content. `selection.moveToPage` is enabled only with more than one page. A pen tap passes
      `source: 'pencil'`, and the tap's `pointerType` derives from the source.
    - `Delete` stays as a second `edit.delete` shortcut beside `Backspace` (no other action declares it).
    - `selection.moveHere` is accepted as an added id (More → "Move here" arms the item 13 claim; `selection.moveTo`
      stays the positional move). The coordinator amends ADR-0006 §5 and the item 16 table.
    - `selection.setLassoFilters` goes: `LassoOptionsPanel` reads and writes `selection.lassoFilters` through
      `services.device` (`get`, `set`, `subscribe`) with `useSyncExternalStore`. `DeviceSettings.setLassoFilters` may
      stay for the engine side.
12. **Issue 12 minor, the context menu.** Register `menu.context` from the overlay fill in a `useEffect`, unregistered
    on unmount, with per-instance state (no module-level state). The `topSlot` radial pill gets a 44 pt minimum height
    and accent tokens and is disabled from `palette.radial`'s `enabled`. The combined `b3s.selectionOverlay` fill is
    accepted; record which deliverables it hosts in the note.
13. **Issue 13 minor.** No numeric literal outside `engine/selection/constants.ts` duplicates one: read
    `INPUT_CONFIG.panSlopPt` and `INPUT_CONFIG.angleLockToleranceDeg`, and import `SIZE_STEP_PCT`.
14. **Issue 14 minor, strings.** The lasso description uses the 03-tool-options §2.4 copy: "Draw around ink, text, or
    images to transform or convert". Every key gets an exact `// src:` citation. Drop `selection.bringForward` and
    `selection.sendBackward` from B3s's block: the z-order rows render only when B6's actions exist, titled from
    `services.actions.get(id)?.title`. List the keys that have no design copy in the note, for V1.
15. **Issue 15 minor, design anatomy.** Match 04 §1.1 and `components.md` D2.1: the box is a solid 1.5 px
    `border.accent` line over a 14% `bg.selected` fill (the lasso loop stays dashed); handles are 10 × 10 pt circles
    with a 2 px `border.accent` ring in 44 × 44 hit zones; the rotate handle is a 26 pt pill with `rotate-cw` on a
    16 pt stem, with the degree badge while rotating. The bar is a Lavender Glass pill (`material.glass.*`,
    `shadow.*.glass`, `radius.full`, `zIndex.popover`), 52 pt tall (48 pt compact): Cut (`scissors`), Copy, Duplicate,
    Recolor (swatch), Convert to Text (`sparkles` + "Text"), More (`ellipsis`); Rotate 90° is in More only. Provide the
    reduced-transparency and high-contrast fallbacks. Tokens only: no literal z-index, colour or inline px. Forward
    `hand` to `Popover`. Compare light, dark, landscape and portrait shots with
    `docs/design/shots/D2-editor-lasso-light-1180x820.png`.
16. **Issue 16 minor, the missing tests.**
    - **Unit:** the lasso boundaries (60% against 59.9% of the spine, 4 against 5 samples, item area 0.5 against
      0.49) and a tap just under and at `panSlopPt`; C1 rule 4 steps 1 to 5 with synthetic `ClipboardEvent`s and a
      `clipboard.read` spy; the keyboard dedupe in both orders and the `.text-layer` `besideItemId` routing; tap
      handlers newest first; `shapeSamples === null` writes nothing; component tests for the bar, the overlay, the
      panel and the menu; fast-check undo/redo identity on stored bytes for transforms, pastes, deletes and Move to
      page through the real `NotebookHistory` (replace the fake at `selection.more.test.ts:315`).
    - **E2E**, split into files of about 90 s each per project, port 5882: finger lasso and tap select; scale and
      rotate with the degree badge; recolour and re-weight; cross-page and cross-notebook clipboard; the Chromium-only
      clipboard PNG and C1 rule 9 with permissions granted; SEL-3 positive with a fake `selection.convertToText`; SHP-2
      on a seeded shape (drag, snap, undo, and the two-tap path); the context-menu rows and Paste at the menu point;
      the 2.5.7 paths; keyboard (Tab into the bar, roving focus, one undo per held key, Escape cancel and clear
      announcements); axe on the bar, the popovers and the context menu in light and dark.
    - **Screenshots** in light and dark, landscape and portrait, inspected and listed (uncommitted).
    - **Local WebKit timings** for the 1,000-stroke transform, recorded in the note as server WebKit numbers, not iPad
      numbers, with the method.
17. **Nits.**
    - 17: one shared clone helper for `clipboard.ts` and `move.ts` copies every record field except `id` and
      `createdAt`, with no `'text'` special case.
    - 18: drop `bottomSlotLabel` (U1's `ContextMenu` then uses `a11y.menuControls`).
    - 19: covered by ruling 11; also wrap the switch rows in `role="group"` with `aria-labelledby={titleId}`.

## Coordinator decisions

- The coordinator amends `B3s.md` (items 1, 12, 15, 16 and 18 to match rulings 2, 8, 9 and 11), ADR-0006 §5
  (`selection.moveHere`) and `docs/KNOWN_ISSUES.md` (read-only lasso and tap select; the public read-only camera seam;
  keyboard vertex editing for Q2).
- If B9-fix2 or B1b-fix Stage B lands on integration before your final CI, merge integration again before that CI.
  Stage B is a precondition for ruling 1 in any case.

## Done means

- Each ruling is met. The tests for rulings 1, 2, 3, 4, 8 and 9 fail on the code at `11b2a0d`; the note shows how.
- Playwright serves `dist-e2e/`: run `npm run build:e2e` after source changes before a single-spec run.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`.
- Typecheck, ESLint, the `src/engine/selection`, `src/engine/layout`, `src/engine/core`, `src/app/editor` and
  `src/app/services/device` unit tests, and single-spec runs of each B3s E2E file on chromium-landscape are green.
  Run the finger-lasso and transform files once each on webkit-portrait for the touch path and take the timings on
  WebKit; no other WebKit runs.
- The full CI passes once at the end, through the queue only:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5882 -r "$PWD" -c 'timeout 2700 npm run ci'`.
  WebKit failures in `e2e/editor-core.spec.ts` belong to B1b-fix while Stage B is not on integration: name them in
  the note and do not chase them. If those are the only failures, run `npm run ci -- --from 8` directly (stages 8
  and 9 are light) and record the result.
- The note `docs/notes/B3s.md` gets a section "Review fixes (2026-12-08)" that maps each ruling to its commits and
  tests.
