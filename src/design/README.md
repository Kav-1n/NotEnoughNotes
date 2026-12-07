# `src/design/`

- **Purpose:** Generated CSS custom properties (`tokens.css`) and TypeScript canvas constants (`tokens.ts`) from `docs/design/tokens.json`, global CSS reset and accessibility rules (`global.css`), self-hosted `@font-face` declarations (`fonts.css`), and theme helpers.
- **May import (`src/`):** `lib` (`lib/pure`).
- **Allowed npm packages:** `@fontsource*` (font asset URLs in `fonts.css`).
- **Owning tasks:** B0 (generator, global CSS, fonts, theme helpers), D1 (`docs/design/tokens.json` source).
