# B3s-fix, app half (worker brief)

Date: 2026-12-08. Project: NotEnoughNotes (iPad note-taking PWA). You are a builder. Coordinator:
`orca_session_id:40f179a7-958c-4f79-b7f3-8d6922d6f20e` (send questions there with `orca orchestration send`).

## Context

B3s (selection and objects) was reviewed: FIX NEEDED. The coordinator's rulings are in
`docs/task-specs/reviews/B3s-fix.md`. The fix round is split in two:

- **Engine half:** the B3s builder (claude-sonnet-5-5) in worktree `b3s-selection`, branch `Kav-1n/b3s-selection`.
  It owns `src/engine/**`, `src/app/services/device/**`, `src/test/**` and `e2e/**` (except your one new spec below).
- **App half (you):** worktree `b3s-ui`, branch `Kav-1n/b3s-ui`, branched from `Kav-1n/b3s-selection` at `c2e4100` or
  later (integration merged in, ruling 2 done). You own `src/app/editor/**` and `src/ui/strings/en.ts`.

At the end, the engine-half worker merges `Kav-1n/b3s-ui` into its branch and runs the final E2E and the full CI.

## Read (in this order; read each doc's summary first)

1. `AGENTS.md`, then `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md`.
2. `docs/task-specs/reviews/B3s-fix.md`: all of it. Your rulings are listed below.
3. `docs/task-specs/B3s.md` (amended 2026-12-08): items 1, 7, 12 to 16 and 18.
4. `docs/notes/B3s-review.md` (on your branch): the issues behind your rulings. `docs/notes/B3s.md`: the builder note.
5. Design: `docs/design/screens/04-selection-objects.md` §1 and §1.1, `docs/design/components.md` D2.1,
   `docs/design/screens/03-tool-options.md` §2.4, and the shot `docs/design/shots/D2-editor-lasso-light-1180x820.png`.

## Your rulings (B3s-fix.md numbers)

- **5, app part.** The recolour palette is one row above or below the bar (04 §1), never inline in it. A
  highlighter-only selection shows `HIGHLIGHTER_PALETTE` (`src/ink/color.ts`). Stroke width is a U1 `Stepper` that steps
  by index over the pen quick widths `[1, 2, 4]` pt and runs `selection.reweight` once per step; it is hidden when no
  pen stroke is selected and shows the quick width nearest the first selected pen stroke's width. Use the snapshot
  fields `hasPen`, `highlighterOnly` and `penWidth`, which the engine half adds first as one small commit on
  `Kav-1n/b3s-selection`. Before this ruling, run `git log --oneline -5 Kav-1n/b3s-selection`; when that commit is
  there, `git merge Kav-1n/b3s-selection`. If it is not there yet, do your other rulings first. If it is still missing
  when nothing else is left, message the coordinator.
- **6, app part.** Named exception: `SelectionActionBar.tsx` and `TransformOverlay.tsx` may import `engineRuntime`
  from `@/engine/core/engine` and read only `camera.toClient`, `camera.subscribe` and `pages.list()`. Nothing else in
  `src/app/editor/selection/**` imports `@/engine/core`. The page count comes from `getSnapshot('page').total`.
- **7, app part.** Bar placement: it never covers a drawn handle's 44 × 44 hit zone. Above the box: bar bottom = rotate
  pill top − 14 pt. Below the box: bar top at least 22 pt below the box. With no handles drawn (read-only): 14 pt from
  the box either way. Extend `placeSelectionBar.test.ts` (both sides, the safe-area clamp, read-only). The bar fades to
  `opacity: 0` with `pointer-events: none` while `phase` is `lasso`, `transform` or `shape` (`micro` motion token;
  instant under reduced motion). Vertex nodes stay 12 pt with 44 × 44 hit zones and are not drawn in read-only. The
  two-tap vertex claim itself is engine work.
- **8, app part.** `TransformOverlay` subscribes to the `status` topic. The action subscriptions in
  `SelectionActionBar` and `CanvasContextMenu` use a version counter bumped in the `subscribe` listener, not
  `list().length`. In read-only, handles and vertex nodes are not drawn, and every writing control (Recolor, Move to
  page…, both Steppers, Cut, Duplicate, Delete, Convert) is `disabled` or `aria-disabled` from its action's `enabled`.
- **11, app part.** The engine half removes the `selection.setLassoFilters` action. `LassoOptionsPanel` reads and writes
  `selection.lassoFilters` through `services.device` (`get`, `set`, `subscribe`) with `useSyncExternalStore`.
- **12.** Register `menu.context` from the overlay fill in a `useEffect`, unregistered on unmount, with per-instance
  state (no module-level state). The `topSlot` radial pill gets a 44 pt minimum height and accent tokens and is
  disabled from `palette.radial`'s `enabled`. The combined `b3s.selectionOverlay` fill stays; record in your note which
  deliverables it hosts.
- **14.** The lasso description uses the 03-tool-options §2.4 copy: "Draw around ink, text, or images to transform or
  convert". Every key gets an exact `// src:` citation. Drop `selection.bringForward` and `selection.sendBackward` from
  the B3s block: the z-order rows render only when B6's actions exist, titled from `services.actions.get(id)?.title`.
  List the keys with no design copy in your note, for V1. The engine half may append one key (the vertex prompt) at
  the end of the B3s block; leave room for it and expect a trivial merge there.
- **15.** Anatomy per 04 §1.1 and D2.1: the box is a solid 1.5 px `border.accent` line over a 14% `bg.selected` fill
  (the lasso loop stays dashed); handles are 10 × 10 pt circles with a 2 px `border.accent` ring in 44 × 44 hit zones;
  the rotate handle is a 26 pt pill with `rotate-cw` on a 16 pt stem, with the degree badge while rotating. The bar is
  a Lavender Glass pill (`material.glass.*`, `shadow.*.glass`, `radius.full`, `zIndex.popover`), 52 pt tall (48 pt
  compact): Cut (`scissors`), Copy, Duplicate, Recolor (swatch), Convert to Text (`sparkles` + "Text"), More
  (`ellipsis`); Rotate 90° is in More only. Provide the reduced-transparency and high-contrast fallbacks. Tokens only:
  no literal z-index, colour or inline px. Forward `hand` to `Popover`.
- **17, app part.** Drop `bottomSlotLabel` (U1's `ContextMenu` then uses `a11y.menuControls`). Wrap the lasso-filter
  switch rows in `role="group"` with `aria-labelledby={titleId}`.
- **16, app part.** Component tests (Vitest, jsdom) for the bar, the overlay, the panel and the menu, covering the
  rulings above (placement, fade, read-only disabled controls, version counter, palette row, Stepper index stepping
  and hiding, status subscription). One new E2E file, `e2e/b3s-anatomy.spec.ts` (yours alone): axe on the bar, its
  popovers and the context menu in light and dark, with the existing helpers in `e2e/support/` used as they are (do not
  edit them; put any new helper inside your spec). Take screenshots of the selection in light and dark, landscape and
  portrait, into `.shots/B3s/` (not committed); compare them with the D2 shot and list them in your note.

## Allowed paths

`src/app/editor/selection/**`, `src/app/editor/engineStrings.ts`, `src/app/editor/installs.ts` and
`src/app/editor/deviceSettingsAdapter.ts` (only if a ruling needs them), the B3s block of `src/ui/strings/en.ts`, the
new `e2e/b3s-anatomy.spec.ts`, and `docs/notes/B3s-ui.md`. Nothing in `src/engine/**`: if one of your rulings needs an
engine change beyond the three snapshot fields, message the coordinator instead.

## Checks (server CPU rules in AGENTS.md)

- Every shell first runs `. scripts/env.sh` from the worktree root.
- While building: `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`.
- Before you report: `npm run typecheck`; the `src/app/editor` unit tests (`npx vitest run src/app/editor`);
  `npm run build:e2e`, then `E2E_PORT=5902 npx playwright test e2e/b3s-anatomy.spec.ts --project=chromium-landscape
  --workers=2` (one spec file, so no queue). Your E2E port is **5902**.
- No full CI from you and no WebKit runs: the final round does both.

## Done means

- Each of your rulings is met, with tests that fail on `c2e4100` for rulings 5, 7 and 8 (say how in the note).
- `docs/notes/B3s-ui.md`: one line per ruling (what changed, the test that covers it), the commands you ran with
  their results, the keys with no design copy, the screenshots list, and open issues.
- Commits on `Kav-1n/b3s-ui` with clear messages (`fix(selection-ui): …`). Do not push.
- Report with `worker_done`: head commit, test results, screenshots, and open questions.
