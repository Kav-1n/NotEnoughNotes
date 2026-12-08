import {
  createElement,
  useEffect,
  useSyncExternalStore,
  type ComponentType,
  type JSX,
} from 'react';
import { loadLibraryCoverThumbnail } from '@/features/templates/boot';

type CoverThumbnail = ComponentType<{ readonly notebookId: string }>;

/**
 * The cover thumbnail stays a lazy chunk, out of the Library entry. Its import can fail, for example offline before
 * the chunk is cached: Vite's preload helper then rejects, or resolves `undefined` when B14's `vite:preloadError`
 * listener (`src/main.tsx`) prevents the error. Either way the card keeps its plain fill, nothing throws, and the
 * failure is not kept: the next mount, or the window's `online` event, tries the import again.
 */
let thumbnail: CoverThumbnail | undefined;
let loading = false;
const listeners = new Set<() => void>();

function load(): void {
  if (thumbnail !== undefined || loading) {
    return;
  }
  loading = true;
  void loadLibraryCoverThumbnail()
    .then(
      (chunk: { readonly LibraryCoverThumbnail?: CoverThumbnail } | undefined) => {
        thumbnail = chunk?.LibraryCoverThumbnail;
      },
      () => undefined,
    )
    .finally(() => {
      loading = false;
      for (const listener of listeners) {
        listener();
      }
    });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('online', load); // the same listener is added only once
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener('online', load);
    }
  };
}

export function LibraryCoverThumbnailFill(props: {
  readonly notebookId: string;
}): JSX.Element | null {
  const Thumbnail = useSyncExternalStore(subscribe, () => thumbnail);
  useEffect(load, []);
  // `null` is the plain fill, as the Suspense fallback showed before. `createElement`, as in `NotebookCard`: the
  // component comes from the store, and its identity never changes once loaded.
  return Thumbnail === undefined ? null : createElement(Thumbnail, props);
}
