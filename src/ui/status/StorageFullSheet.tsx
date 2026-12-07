import { useEffect, type JSX } from 'react';
import { announce } from '@/ui/a11y';
import { Sheet } from '@/ui/overlays';
import { Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './Status.module.css';

export interface StorageFullSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onEmptyTrash?: () => void;
  readonly onRemoveModel?: () => void;
  readonly onExportNotebook?: () => void;
}

/**
 * Modal StorageFullSheet (D2f R2l, ARCH §8).
 * Takes focus, guides the user to free space on this iPad, and NEVER deletes user data automatically.
 */
export function StorageFullSheet({
  open,
  onClose,
  onEmptyTrash,
  onRemoveModel,
  onExportNotebook,
}: StorageFullSheetProps): JSX.Element | null {
  useEffect(() => {
    if (open) {
      announce(t('state.storageFullTitle'));
    }
  }, [open]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('state.storageFullTitle')}
      detent="large"
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t('common.done')}
        </Button>
      }
    >
      <p>{t('state.storageFullBody')}</p>
      <div className={styles.storageFullActions}>
        {onEmptyTrash ? (
          <Button variant="danger" icon="trash" onClick={onEmptyTrash}>
            {t('library.emptyTrash')}
          </Button>
        ) : null}
        {onRemoveModel ? (
          <Button variant="secondary" icon="trash" onClick={onRemoveModel}>
            {t('settings.hwrRemove')}
          </Button>
        ) : null}
        {onExportNotebook ? (
          <Button variant="primary" icon="download" onClick={onExportNotebook}>
            {t('state.exportFromMemory')}
          </Button>
        ) : null}
      </div>
    </Sheet>
  );
}
