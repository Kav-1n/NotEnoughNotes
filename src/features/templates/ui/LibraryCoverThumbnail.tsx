import { useEffect, useSyncExternalStore, type JSX } from 'react';
import { PaperPreview } from '@/ui/paper';
import { getActiveThumbnailService } from '../index';
import type { ThumbnailEntry } from '../thumbnails';
import styles from './Pages.module.css';

export interface LibraryCoverThumbnailProps {
  readonly notebookId: string;
}

function noopSubscribe(): () => void {
  return () => undefined;
}

export function LibraryCoverThumbnail({ notebookId }: LibraryCoverThumbnailProps): JSX.Element {
  const service = getActiveThumbnailService();

  useEffect(() => {
    service?.requestNotebookCover(notebookId);
  }, [service, notebookId]);

  const entry: ThumbnailEntry | null = useSyncExternalStore(
    (cb) => (service ? service.subscribeNotebookCover(notebookId, cb) : noopSubscribe()),
    () => (service ? service.getNotebookCover(notebookId) : null),
    () => null,
  );

  if (entry) {
    return (
      <img
        src={entry.url}
        alt=""
        aria-hidden="true"
        className={styles.coverThumbImg}
        loading="lazy"
        decoding="async"
      />
    );
  }

  return <PaperPreview paper="white" template="lined" />;
}
