# Rulings applied to B3 and B3s (2026-12-07)

Worker note for the coordinator's B3/B3s rulings. Files changed (all uncommitted, shared worktree `chinook`):
`docs/task-specs/B3.md`, `docs/task-specs/B3s.md`, `docs/task-specs/reviews/B3-review.md` (new),
`docs/task-specs/reviews/B3s-review.md` (new), this note. Every "(coordinator: confirm)", "decision to confirm"
and "(prop.)" mark is gone; each spec ends with a "Coordinator rulings (2026-12-07)" section (one line per ruling)
before "Wave-1/2 names used". Lines ≤ 120 characters and a blank line before every heading were checked by script.

Sources checked besides the rulings: U1 worktree `src/ui/toolbar/EditorChrome.tsx`, `types.ts`, `overflow.ts`,
`src/ui/overlays/ContextMenu.tsx` (`topSlot`); B2 worktree `src/model/prefs.ts` (per-entry methods,
`GESTURE_RANGES`, `GESTURE_ACTION_KEYS`); the finalised `B12.md` and `docs/notes/rulings-B12.md`.

## Shared rulings
- **S1.** Both Seams sections now open with "Uses (B1b as amended 2026-12-07)" listing the fixed names
  (`installTools`/`ToolsEnv`/`ToolsInstall`, `installSelection`/`SelectionEnv`/`SelectionInstall`,
  `toolSettings` topic, `toolsState`/`setToolsState`, `lassoFilters`/`setLassoFilters`, the `EngineStrings`
  blocks, `excludeFromTiles`, `renderSelection`, `setPointerInterceptor` + `PointerClaim`, SlotMap
  `editor.overlay` and `editor.toolOptionsPanel` with the fixed props, `engine.subscribe`/`getSnapshot`,
  `useServices().actions.invoke`), plus "use the shipped name and record the mapping". J3: B3s item 1 now carries
  the pointer-claim contract (renamed "Selection state and pointer claims"); `SelectionApi` is the five members
  with no pointer or hit-test members. J10: `palette.radial` (B3) and `selection.selectAt`, `selection.moveTo`,
  `edit.paste`, `menu.context` (B3s) read `ctx.point`; the B3s table lost every `{ x, y }` / `{ point? }` arg.
  J8: B3 item 3 emits `holdShape` once per snap; B3s rulings line says it emits nothing.
- **S2.** B3 items 6, 9, 10, 11, 16: per-entry writes only (`setPreset`, `deletePreset`, `setPaletteColor`,
  `deletePaletteColor`), reorder = new fractional `order`, `prefs.toolbar` written whole, `snap.enabled` the only
  gesture key written (`setGesture`), no `ToolSettingsApi` snap members. `parsePalette` and `readSnapPrefs`
  removed; `parsePresets`, `parseToolbarPrefs`, `parseToolsState` kept. B2 Seams bullet deleted, and the "B12
  validates the full `prefs.gestures` map" sentence removed. Unit tests added: spy asserts no whole-map write,
  reorder writes one entry, `setGesture` only with `'snap.enabled'`.
- **S3.** Specs keep citing wave-3a decision 1; nothing else to do in these files.
- **S4.** All ids kept as drafted without "(prop.)"; `toolbar.dockOptions` added to B3's table; the hooks by
  others listed in B3s item 16 (B10, B7, B6, B5, B4).
- **S5.** B3s item 8: skip without the hook (`selection.pasteSkipped`), abort on any rejection with a status
  message and nothing written. I added the key `selection.pasteFailed` for that status message (S6, no design
  copy; for V1).
- **S6.** Both strings items now say "B3's / B3s's `en.ts` `// src:` block" and "shortest plain label, listed for
  V1" where no design copy exists.
- **S7.** Ports 5881 / 5882 stated in each Tests section, acceptance checklist and review spec; reviewers as drafted.

## B3 rulings
- **B3-1.** Item 1 and Out of scope: B1p (model) → B3x (tool, Pencil segment); factory accepts code 5. Blocks
  line names B3x's pencil.
- **B3-2.** No hand tool; Space-held pan is B12's `view.panHold`; "B3 never binds Space" in item 13, Seams, rulings.
- **B3-3.** Item 3 reads `INPUT_CONFIG.snapDriftPt`, `snapMorphMs`, `angleLockToleranceDeg`; item 4 uses
  `angleLockToleranceDeg`; item 12 uses `longPressMs`. Delay clamp tests (299/300/1000/1001) removed; added live
  300 ms / 1000 ms and switch-off tests; thresholds read from config and prefs, never literals.
- **B3-4.** Items 12, 15, 16: synced `prefs.toolbar` LWW; device `tools.state` and `toolbar.puckCorner`
  (`'auto' | PuckCorner`, default `'auto'`).
- **B3-5.** Item 12 reorder rule kept; pinned Radial button explicitly not built, V1 aligns 03 §3.2 and 11 §2.4.
- **B3-6.** Item 12 keeps the TOOL-1/TOOL-2 sentence as fact.
- **B3-7.** Item 7: not built, switch not rendered, KNOWN_ISSUES entry, ADR-0003 codec amendment needed first.
- **B3-8.** Items 3, 4, 6: Snap Angle Lock and highlighter straight-snap live in `tools.state`.
- **B3-9.** Item 13: `page.clear` is B3's for good; B4 Seams bullet says page menus invoke it by id.
- **B3-10.** Items 14 and 17: Radial palette row group (six rows, choices, unavailable slot, Reset to defaults).
- **B3-11.** Item 11: presets store the stabiliser; `toolbar-rows.json` wins on slot counts.
- **B3-12.** Item 14 openings list rewritten to the ruling (squeeze folded into "a Pencil action", native B15).
- **B3-13.** Item 15: `onExitFocus` / `onOpenFocusMenu`.
- **B3-14.** Tests: new Component bullet for the Settings exports; E2E covers the in-context entry points.
- **B3-15.** Allowed paths: named exceptions for the ballpoint move and registration line; item 13 note that
  `tool.select:ballpoint` has no shortcut; items 2, 3, 7, 15 state the accepted decisions.
- **B3-16.** Nothing to change (routing in the header is as drafted).
- **B3-17.** Item 12 rewritten as a bullet list of EditorChrome's shipped props; `toolbar.dockOptions` popover
  added; Seams says "U1: no change"; Wave-1/2 names list the shipped props. All FocusPuck `corner?`/`badge?`/
  `onDragEnd`, ToolbarCapsule `orientation?` and ContextMenu `header?` mentions removed.
- **B3-18.** B3s Seams bullet in B3: dot from `selection` snapshot `filtersActive`, no import, no field → no dot.
- **B3-19.** `DrawAndHoldRows` and `settings.drawHold` / `drawHoldDelay` removed; item 17 states B13's §2.2
  assembly and that §2.3's switch and slider are B12's.
- **B3-20.** Item 16 lists exactly as ruled.

## B3s rulings
- **B3s-1, -2, -4, -6, -7, -9.** Folded into items 6, 8, 5, 7, 11 and 8 respectively.
- **B3s-3.** Item 8 Move to page: load target page, await attachment, one multi-doc run (B2.md §3); test asserts
  one undo restores both and one redo re-applies both.
- **B3s-5.** New item 18 (constants file). `ROTATE_SNAP_DEG` is defined from
  `INPUT_CONFIG.angleLockToleranceDeg`: I judged the rotate snap to be the same tolerance concept. Deliverable
  count is now 1–18.
- **B3s-8.** Allowed paths opens with "B3s owns the selection paths that B1b item 15 listed"; item 14 and Seams
  name the new `keys.ts` block.
- **B3s-10.** Items 1, 2, 4, 9, 13 and Seams use the claim names; tests add a fake-router claim bullet and the
  touch palm rollback.
- **B3s-11.** Action table, items 3, 8, 11, 13 and the B5/B4 Seams bullet use `ctx.point`.
- **B3s-12.** Item 3 rewritten to the tap routing with `ItemKind.onTap?`; Seams ItemKind bullet lists both hooks.
- **B3s-13.** Item 12 states one action per chord, no `preventDefault` when disabled, B12's composite-widget rule;
  the fall-through sentences are gone (item 16 and Seams).

## Interpretations and anything not applied as written
1. **B3-17 "B3 supplies the items from `dockRowFor` for Left/Right".** Shipped EditorChrome calls `overflowFor`
   and `dockRowFor(height, items)` itself on the `items` prop (and treats Left/Right as vertical only when the
   window is ≥ 744 pt wide). Rows are matched by `ToolbarItem.slot`. So B3.md says B3 supplies `items` and never
   builds rows for the chrome; reorder works by reassigning the tools' `slot`s inside the tools cluster. Same
   outcome, different mechanism; the coordinator may want this wording in B1b and `_build-common.md` too.
2. **Dock drag mechanics.** The draft had B3 implementing drop zones (top 20 / bottom 24 / left 20 / right 20),
   a 348 ms spring and the ≥ 16 pt page-pill gap. U1 amendment 7 ships the drag (24 pt threshold, nearest edge)
   inside EditorChrome, so B3 only persists `onDockDragEnd`; the "dock drop zones" unit test was removed. If
   02-editor's drop-zone numbers differ from U1's nearest-edge rule, that is a U1 follow-up, not B3's.
3. **Highlighter hold.** B3 item 4 uses item 3's drift and `snap.delayMs` timing but only its own `tools.state`
   switch (not `snap.enabled`), and it emits no `holdShape` (S1 ties `holdShape` to the draw-and-hold shape
   snap). Say if the highlighter should emit a chip too.
4. **TOOL-2 E2E "order and hidden survive reload".** The reorder/hide UI is not mounted before B13, so the B3
   E2E seeds `prefs.toolbar` and checks it after reload; the UI itself is covered by component tests (B3-14).
5. **Paste fallback.** Without `ctx.point`, same-page paste now always offsets by `PASTE_OFFSET_PT` (the draft
   only offset "when it would cover the original"); cross-page paste goes to the viewport centre, as ruled.
6. **New string keys without design copy (for V1):** B3 `settings.radialPalette`, `settings.radialSlot`
   (`{n}`, "Slot {n}" clockwise from the top), `settings.radialReset`, `settings.radialUnavailable`,
   `editor.puckCornerAuto`; B3s `selection.pasteFailed`. Plus the drafted proposals listed in each strings item.

## Conflicts found with other docs
- **ADR-0006 §3** still says "Space held = temporary hand tool" and **ADR-0005** (link activation) says "a finger
  tap or the hand tool activates them". Both conflict with B3-2 (no hand tool; `view.panHold`). The planned
  ADR-0002 §8 amendment does not cover these two lines.
- **B12.md** (item 9, `A4x` / `D3-recheck` routing line) says "B12 binds `X`/double-tap". `X` is declared by B3's
  `tool.previous`; if B12 means a Pencil double-tap binding to `tool.previous` there is no clash, but if it declares
  `X` itself the J12 uniqueness test will fail. Worth one clarifying word in B12.md.
- **B12.md** keeps `view.panHold` as `displayOnly: true` with `shortcuts: [Space]`, consistent with B3 never
  binding Space.
- Design docs needing V1 alignment (already ruled, listed for tracking): 11-settings §2.4 (radial row missing,
  pinned Radial button), 03-tool-options §3.2 (pinned Radial button), components 1.3 (preset slot counts),
  components D2.1 (12 pt → 14 pt).
- Pending coordinator amendments these specs are written against: B1b (S1 names, ballpoint line move, item 15
  owner names, `editor.overlay` props, `config.ts` entries without `snapDelayMs`/`snapLockToleranceDeg`/
  `highlighterLockDeg`), B2w (`tools.state`, `toolbar.puckCorner`, `selection.lassoFilters` blocks), ARCH §6.5
  (`prepareClone?`, `onTap?`), ADR-0006 §5 (new action ids), ADR-0003 §9 ("toolbar UI state"), ADR-0002 §8, PRD
  §5.13 wording.
