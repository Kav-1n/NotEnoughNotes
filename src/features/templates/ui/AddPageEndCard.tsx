import { useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import { Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { extensionContextOf } from '../extension';
import { PullToAddSign } from './PullToAddSign';
import styles from './Pages.module.css';

export interface AddPageEndCardProps {
  readonly engine: Engine;
  readonly notebookId: string;
}

export function AddPageEndCard({ engine }: AddPageEndCardProps): JSX.Element | null {
  const status = useSyncExternalStore(
    (cb) => engine.subscribe('status', cb),
    () => engine.getSnapshot('status'),
    () => engine.getSnapshot('status'),
  );

  if (status.readOnly) return null;

  const ctx = extensionContextOf(engine);

  const handleAddPage = (): void => {
    const pages = ctx?.pages.list() ?? [];
    const lastId = pages[pages.length - 1]?.id;
    void ctx?.actions.invoke(
      'page.insertAfter',
      { screen: 'editor', source: 'toolbar' },
      lastId ? { pageId: lastId } : undefined,
    );
  };

  const handleChooseTemplate = (): void => {
    const pages = ctx?.pages.list() ?? [];
    const lastId = pages[pages.length - 1]?.id;
    void ctx?.actions.invoke(
      'page.paperTemplate',
      { screen: 'editor', source: 'toolbar' },
      lastId ? { pageId: lastId } : undefined,
    );
  };

  return (
    <div className={styles.endCardWrap} data-testid="add-page-end-card">
      <div className={styles.endCardScale}>
        <div className={styles.endCard} data-end-card-surface="">
          {/* HF7: `data-nen-canvas-control` (the engine's CANVAS_CONTROL_ATTRIBUTE) lets a finger or Pencil tap press
              these buttons inside the canvas, where the router prevents every touchstart. */}
          <Button
            variant="primary"
            icon="file-plus"
            onClick={handleAddPage}
            data-nen-canvas-control=""
          >
            {t('editor.addPageEndCard')}
          </Button>
          <Button
            variant="secondary"
            icon="notebook"
            onClick={handleChooseTemplate}
            data-nen-canvas-control=""
          >
            {t('editor.chooseTemplate')}
          </Button>
        </div>
        <PullToAddSign engine={engine} />
      </div>
    </div>
  );
}
