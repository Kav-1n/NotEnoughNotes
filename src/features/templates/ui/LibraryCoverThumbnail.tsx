import { useEffect, useSyncExternalStore, type JSX } from 'react';
import { PaperPreview } from '@/ui/paper';
import {
  ensureThumbnailService,
  getActiveThumbnailService,
  subscribeThumbnailServiceReady,
} from '../runtime';
import type { ThumbnailEntry } from '../thumbnails';
import styles from './LibraryCoverThumbnail.module.css';

export interface LibraryCoverThumbnailProps {
  readonly notebookId: string;
}

function noopSubscribe(): () => void {
  return () => undefined;
}

export function LibraryCoverThumbnail({ notebookId }: LibraryCoverThumbnailProps): JSX.Element {
  const service = useSyncExternalStore(
    subscribeThumbnailServiceReady,
    getActiveThumbnailService,
    () => null,
  );

  useEffect(() => {
    let active = true;
    void ensureThumbnailService().then((svc) => {
      if (active && svc) {
        svc.requestNotebookCover(notebookId);
      }
    });
    return () => {
      active = false;
    };
  }, [notebookId]);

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

  const meta = service ? service.getNotebookCoverMeta(notebookId) : null;
  return <PaperPreview paper={meta?.paper ?? 'white'} template={meta?.template ?? 'lined'} />;
}
