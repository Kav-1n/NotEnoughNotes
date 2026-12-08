// The single registration path for the editor string and icon catalogues (both are plain data).
// Importing this module registers them, once. Who imports it:
// - `src/app/editor/installs.ts` (region P1): the editor route, so the editor chunk always has its labels;
// - lazy library-side chunks that render editor UI (the gallery today), see scripts/catalogue-guards.test.ts;
// - `src/test/setupCatalogues.ts`: every unit test.
import { EDITOR_ICON_MAP } from '@/ui/icons/editorIcons';
import { registerIcons } from '@/ui/icons/Icon';
import { editorStrings } from './editor';
import { registerStrings } from './t';

let registered = false;

/** Registers the editor catalogues. Safe to call more than once: only the first call does anything. */
export function registerEditorCatalogues(): void {
  if (registered) return;
  registered = true;
  registerStrings(editorStrings);
  registerIcons(EDITOR_ICON_MAP);
}

registerEditorCatalogues();
