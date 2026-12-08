import { BALLPOINT_ID, createBallpoint } from '@/engine/builtin/ballpoint';
import type { AppServices } from '@/app/services';

export function installEditor(services: AppServices): () => void {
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

// region P1 (editor catalogues)
// Static imports of the editor chunk: registering here costs no extra request. They sit at the end of the file so
// feature branches that edit the import block or the regions above never conflict with them. ES imports are hoisted,
// so this runs when the module loads, before `EditorScreen` renders its first label (before `installEditor` runs).
import { EDITOR_ICON_MAP } from '@/ui/icons/editorIcons';
import { registerIcons } from '@/ui/icons/Icon';
import { editorStrings } from '@/ui/strings/editor';
import { registerStrings } from '@/ui/strings/t';

registerStrings(editorStrings);
registerIcons(EDITOR_ICON_MAP);
// endregion P1
