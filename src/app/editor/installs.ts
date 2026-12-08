import { BALLPOINT_ID, createBallpoint } from '@/engine/builtin/ballpoint';
import type { AppServices } from '@/app/services';
import { EDITOR_ICON_MAP } from '@/ui/icons/editorIcons';
import { registerIcons } from '@/ui/icons/Icon';
import { editorStrings } from '@/ui/strings/editor';
import { registerStrings } from '@/ui/strings/t';

/**
 * Registers the editor-only string and icon catalogues (static imports of the editor chunk, so opening the editor
 * costs no extra request). Idempotent. Runs when this module loads, which is before `EditorScreen` renders its first
 * label, and again from `installEditor` so engine tests that skip the screen are covered.
 */
function registerEditorCatalogues(): void {
  registerStrings(editorStrings);
  registerIcons(EDITOR_ICON_MAP);
}

registerEditorCatalogues();

export function installEditor(services: AppServices): () => void {
  registerEditorCatalogues();
  const cleanups: (() => void)[] = [];
  // region B1b
  cleanups.push(services.tools.register(BALLPOINT_ID, createBallpoint));
  // endregion B1b
  // region B3
  // endregion B3
  // region B3s
  // endregion B3s
  // region B4
  // endregion B4
  // region B5
  // endregion B5
  // region B12
  // endregion B12
  // region B3x
  // endregion B3x
  // region B6
  // endregion B6
  // region B7
  // endregion B7
  // region B8
  // endregion B8
  // region B10
  // endregion B10
  return () => {
    for (const cleanup of cleanups.reverse()) cleanup();
  };
}
