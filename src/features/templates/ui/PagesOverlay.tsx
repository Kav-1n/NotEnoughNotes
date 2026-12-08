import { useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import { Dialog, type WritingHand } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { extensionContextOf } from '../extension';
import { templatesControllerOf, type TemplatesSnapshot } from '../state';
import { PageNavigator } from './PageNavigator';
import { PaperTemplateSheet } from './PaperTemplateSheet';

export interface PagesOverlayProps {
  readonly engine: Engine;
  readonly notebookId: string;
  readonly widthClass: 'compact' | 'medium' | 'regular' | 'expanded' | 'wide';
  readonly hand: WritingHand;
}

const EMPTY_SNAPSHOT: TemplatesSnapshot = {
  navigatorOpen: false,
  tab: 'pages',
  gridOpen: false,
  returnTarget: null,
  paperSheetOpen: false,
  paperSheetPageId: null,
  marginShrinkConfirmPageId: null,
};

function noopSubscribe(): () => void {
  return () => undefined;
}

export function PagesOverlay({
  engine,
  notebookId,
  widthClass,
  hand,
}: PagesOverlayProps): JSX.Element | null {
  const controller = templatesControllerOf(engine);
  const ctx = extensionContextOf(engine);

  const snap = useSyncExternalStore(
    (cb) => (controller ? controller.subscribe(cb) : noopSubscribe()),
    () => (controller ? controller.getSnapshot() : EMPTY_SNAPSHOT),
    () => EMPTY_SNAPSHOT,
  );

  if (!controller || !ctx) return null;

  return (
    <>
      <PageNavigator
        engine={engine}
        ctx={ctx}
        controller={controller}
        notebookId={notebookId}
        widthClass={widthClass}
        hand={hand}
        open={snap.navigatorOpen}
        tab={snap.tab}
        gridOpen={snap.gridOpen}
      />

      <PaperTemplateSheet
        key={snap.paperSheetOpen ? (snap.paperSheetPageId ?? 'current') : 'closed'}
        ctx={ctx}
        pageId={snap.paperSheetPageId}
        open={snap.paperSheetOpen}
        compact={widthClass === 'compact'}
        onClose={() => {
          controller.closePaperSheet();
        }}
      />

      <Dialog
        open={snap.marginShrinkConfirmPageId !== null}
        onClose={() => {
          controller.closeMarginShrinkConfirm();
        }}
        onConfirm={() => {
          const targetId = snap.marginShrinkConfirmPageId;
          controller.closeMarginShrinkConfirm();
          if (targetId) {
            void ctx.actions.invoke(
              'page.toggleRightMargin',
              { screen: 'editor', source: 'menu' },
              { pageId: targetId, force: true },
            );
          }
        }}
        title={t('pages.marginShrinkTitle')}
        body={t('editor.marginShrinkWarn')}
        confirmLabel={t('pages.marginShrinkConfirm')}
        destructive
      />
    </>
  );
}
