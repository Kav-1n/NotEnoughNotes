import { BALLPOINT_ID, createBallpoint } from '@/engine/builtin/ballpoint';
import type { AppServices } from '@/app/services';
import { registerSlotFill } from '@/app/slots'; // B4
import { ColumnFooterSlotFill, PageIndicatorSlotFill, PagesOverlaySlotFill } from './pages'; // B4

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
  cleanups.push(
    registerSlotFill('editor.pageIndicator', {
      id: 'b4.pageIndicator',
      Component: PageIndicatorSlotFill,
    }),
    registerSlotFill('editor.columnFooter', {
      id: 'b4.columnFooter',
      Component: ColumnFooterSlotFill,
    }),
    registerSlotFill('editor.overlay', {
      id: 'b4.pagesOverlay',
      Component: PagesOverlaySlotFill,
    }),
  );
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
