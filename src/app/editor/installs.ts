import { BALLPOINT_ID, createBallpoint } from '@/engine/builtin/ballpoint';
import { lassoToolFactory, selectionExtension } from '@/engine/selection';
import { LassoOptionsPanel } from './selection/LassoOptionsPanel';
import { canvasMenuAction } from './selection/CanvasContextMenu';
import { SelectionOverlay } from './selection/SelectionOverlay';
import { registerSlotFill } from '@/app/slots';
import type { AppServices } from '@/app/services';

export function installEditor(services: AppServices): () => void {
  const cleanups: (() => void)[] = [];
  // region B1b
  cleanups.push(services.tools.register(BALLPOINT_ID, createBallpoint));
  // endregion B1b
  // region B3
  // endregion B3
  // region B3s
  cleanups.push(services.tools.register('lasso', lassoToolFactory));
  cleanups.push(services.extensions.register('b3s.selection', selectionExtension));
  cleanups.push(
    registerSlotFill('editor.overlay', {
      id: 'b3s.selectionOverlay',
      order: 20,
      Component: SelectionOverlay,
    }),
  );
  cleanups.push(services.actions.register(canvasMenuAction));
  cleanups.push(
    registerSlotFill('editor.toolOptionsPanel', {
      id: 'b3s.lassoOptions',
      order: 20,
      Component: LassoOptionsPanel,
    }),
  );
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
