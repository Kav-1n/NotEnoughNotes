# `src/engine/`

- **Purpose:** Imperative editor engine (DOM, no React): camera, page layout and virtualisation, input router, palm shield, gesture recogniser, tool/background/item registries, selection, spatial index (`rbush`), tile renderer, wet-ink layer, overlay layer, and trace recording/replay. Never imports a feature.
- **May import (`src/`):** `ink`, `model`, `platform`, `lib` (`lib/pure`).
- **Allowed npm packages:** `rbush`, `yjs`.
- **Owning tasks:** B1b, B3, B3s, B12.
