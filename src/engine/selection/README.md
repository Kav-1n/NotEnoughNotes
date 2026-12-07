# Selection (B3s)

Engine extension for lasso, tap select, transform box, recolor/re-weight, clipboard, duplicate, move to page,
shape vertex editing and the canvas context menu. App UI lives in `src/app/editor/selection/`.

- `state.ts` selection controller and snapshot (`SelectionInput` / `SelectionSnapshot`).
- `lasso.ts`, `tap.ts`, `transform.ts`, `move.ts`, `shapeEdit.ts` pointer claims and geometry.
- `ops.ts`, `clipboard.ts`, `clipboardActions.ts` history-grouped operations (one undo step each).
- `extension.ts` registers the actions; `constants.ts` holds tunables; `strings.ts` the catalog accessors.
- Contracts for later tasks: items may expose `prepareClone?` (duplicate/paste) and `onTap?` (tap select).
