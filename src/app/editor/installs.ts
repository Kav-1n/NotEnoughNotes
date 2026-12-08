import { BALLPOINT_ID, createBallpoint } from '@/engine/builtin/ballpoint';
import type { AppServices } from '@/app/services';
import { registerSlotFill } from '@/app/slots';
import { createScribbleFilter, SCRIBBLE_FILTER_ID } from '@/engine/gestures/scribbleFilter'; // B12
import { install as installText } from '@/features/text';
import { t } from '@/ui/strings'; // B12
import { registerHudAction } from './hud/hudAction'; // B12
import { HudOverlay } from './hud/HudOverlay'; // B12
import { TEXT_TAP_OWNER_ID, textTapOwner } from './hud/textTapOwner'; // B12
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
  cleanups.push(
    services.strokeFilters.register(
      SCRIBBLE_FILTER_ID,
      createScribbleFilter({
        enabled: () => services.prefs.accessor.get('gestures')['scribbleErase.enabled'],
        label: () => t('editor.scribbleEraseLabel'),
      }),
    ),
    registerSlotFill('editor.overlay', { id: 'b12.hud', Component: HudOverlay }),
    registerHudAction(services.actions, services.device),
    services.extensions.register(TEXT_TAP_OWNER_ID, textTapOwner),
  );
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
