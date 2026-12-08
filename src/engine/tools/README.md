# `src/engine/tools/`

B3 writing tools, draw-and-hold shape snap, hover preview, persistent tool settings, and engine-side tool actions.

## Modules
- `prefs.ts` — Pure validators (`parsePresets`, `parseToolbarPrefs`, `parseToolsState`), defaults, and single-home pen/preset tables (with `// region B3x` extension points for B3x named exception 1).
- `settings.ts` — `createToolSettings`, replacing B1b's in-memory `ToolSettingsApi`, persisting `tools.state` to device storage and reading synced `presets`, `palette`, and `gestures` live from `PrefsAccessor`.
- `hover.ts` — `createHoverPreview` for nib footprint and eraser ring overlays.
- `drawHold.ts` — Pure draw-and-hold state machine (`createDrawHold`, `adjustFit`) reading `INPUT_CONFIG` constants and synced `snap.delayMs` / `snap.enabled`.
- `pen.ts` — Shared pen core (`createPenTool`) for `ballpoint`, `fountain`, and `fineliner` (factory also accepts code 5 for B1p/B3x).
- `ballpoint.ts` — Moved from `src/engine/builtin/ballpoint.ts` (B3 named exception B3-15).
- `highlighter.ts` — Chisel highlighter (tool 4) with independent straight-line hold snap.
- `eraser.ts` — Stroke and precise eraser with grouped undo (`history.group`), highlighter-only, and return-to-previous-tool options.
- `shape.ts` — Shape tool inheriting active pen style, instant snap on `pointerup` with raw fallback.
- `index.ts` — `installTools(env)` and `createToolsExtension`.
