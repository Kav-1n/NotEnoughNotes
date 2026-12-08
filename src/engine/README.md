# `src/engine/`

- **Purpose:** Imperative editor engine (DOM, no React): camera, page layout and virtualisation, input router, palm shield, gesture recogniser, tool/background/item registries, selection, spatial index (`rbush`), tile renderer, wet-ink layer, overlay layer, and trace recording/replay. Never imports a feature.
- **May import (`src/`):** `ink`, `model`, `platform`, `lib` (`lib/pure`).
- **Allowed npm packages:** `rbush`, `yjs`.
- **Owning tasks:** B1b, B3, B3s, B12.

## B12: palm shield, gestures, Pencil and the scribble filter

- `palm/shield.ts`: the ADR-0006 §2 palm shield (contact size, pen lockout, grazing buffer, pen arrival, cancelled
  strokes, corner swipes, the Safari-tab edge guard, the draw-mode handover). `reclassifyAsPalm` releases a claim token
  exactly once (E4), and a rejected contact rolls its camera, ink or `PointerClaim` effects back (E3). The shield asks
  the tap owners (`gestures/tapOwners.ts`; an armed B5 text handle) at the raw down.
- `gestures/`: `installGestures(env)` (it replaced B1b's stub) wires the pure recogniser (`recognizer.ts`, every
  ADR-0006 §3 row, J11 taps and double taps), Apple Pencil double-tap and squeeze (`pencil.ts`), gesture prefs
  (`prefs.ts`: `resolveGestureAction`, `readPencilPrefs`), gesture events (`events.ts`: `subscribeGestureEvents` for
  ONB-1, the HUD and the Test Pad), the `scribble` stroke-end filter (`scribbleFilter.ts`, INK-6, one `history.run`
  per erase) and the Test Pad's in-memory notebook (`scratchNotebook.ts`). A 1-finger draw claims its tool through
  B1b-fix ruling 17's `claimTool`.
- `input/config.ts`: `INPUT_CONFIG` (B12 owns it after B1b). Only the eight palm thresholds take device overrides,
  clamped to their ranges.
- `// region B12` blocks in `input/router.ts` and `input/gesture.ts`: the hook points (palm handover, 1-finger modes,
  hover preview), timer and installer effects, the Safari-tab edge guard (prevented even over a focused text box),
  three fingers left to iPadOS while a canvas text box is edited, a read-only view of the live contacts (INK-9 touch
  details), and the merged release. When the grazing buffer releases several held fingers in one step, the router
  replays every landing before any lift at the same timestamp. WebKit stamps events to 1 ms, so a quick 2- or
  3-finger tap could otherwise reach the recogniser as separate one-finger taps.
