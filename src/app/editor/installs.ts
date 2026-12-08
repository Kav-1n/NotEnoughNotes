import { BALLPOINT_ID, createBallpoint } from '@/engine/builtin/ballpoint';
import { installTemplatesEditor } from '@/features/templates'; // B4
import type { AppServices } from '@/app/services';
import { registerSlotFill } from '@/app/slots';
import { showToast } from '@/app/status'; // B4
import { install as installText } from '@/features/text';
import { ColumnFooterSlotFill, PageIndicatorSlotFill, PagesOverlaySlotFill } from './pages'; // B4
import { TextFormatBarFill, TextLinkChipFill, TextToolOptionsFill } from './text/fills';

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
    installTemplatesEditor({
      backgrounds: services.backgrounds,
      extensions: services.extensions,
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      model: services.model,
      device: services.device,
      scheduler: services.scheduler,
      clock: services.clock,
      ids: services.ids,
      bridge: services.bridge,
      createWorker: () =>
        new Worker(new URL('../../workers/thumbs.ts', import.meta.url), { type: 'module' }),
      onNotifyError: (key) => {
        showToast({ key, tone: 'danger' } as unknown as Parameters<typeof showToast>[0]);
      },
      onToast: (opts) => {
        showToast(opts as Parameters<typeof showToast>[0]);
      },
    }),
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
  cleanups.push(
    installText({
      items: services.items,
      tools: services.tools,
      extensions: services.extensions,
      origins: services.origins,
      docStore: services.docStore,
      idle: services.idle,
    }),
    registerSlotFill('editor.overlay', { id: 'b5.formatBar', Component: TextFormatBarFill }),
    registerSlotFill('editor.overlay', { id: 'b5.linkChip', Component: TextLinkChipFill }),
    registerSlotFill('editor.toolOptionsPanel', { id: 'text', Component: TextToolOptionsFill }),
  );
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
